# Архитектура

## Общая схема

```mermaid
flowchart LR
    subgraph Client[Браузер]
        SPA[Vue 3 SPA<br/>Pinia + Router + i18n]
        VF[Vue Flow<br/>канвас]
        TT[Tiptap<br/>редактор]
        SPA --- VF
        SPA --- TT
    end

    subgraph Server[Backend · ванильный PHP]
        NG[Nginx]
        FC[public/index.php<br/>front controller]
        R[Router fast-route]
        MW[Middleware: RequestId · CORS · RateLimit · Auth]
        C[Controllers]
        S[Services]
        REP[Repositories · PDO]
        NG --> FC --> R --> MW --> C --> S --> REP
    end

    PG[(PostgreSQL)]
    S3[(MinIO / S3<br/>bucket vistynq-media)]
    SMTP[SMTP · Mailpit в dev]

    SPA -- "REST JSON /api/v1<br/>Authorization: Bearer access" --> NG
    REP --> PG
    S -- "aws-sdk: PutObject, presigned GET" --> S3
    S --> SMTP
    SPA -- "presigned URL" --> S3
```

- Фронт и бэк раздельные: SPA отдаётся с `http://localhost:5173` (dev) / статики за nginx (prod), API живёт на `http://localhost:8000`.
- Бэкенд — stateless REST (кроме refresh-куки), вся бизнес-логика в Services, доступ к БД только через Repositories (PDO, подготовленные запросы).
- **Именование:** в JSON, TypeScript и коде — `camelCase`; в БД — `snake_case`. Преобразование выполняют только Repositories/Models (см. [data-model.md](data-model.md)).
- Разделение слоёв (R09): сервисы и контроллеры зависят от интерфейсов репозиториев (`*Interface`), а не от реализаций; все биндинги регистрируются в одном месте — `Support/ContainerFactory` (Kernel и интеграционные тесты используют одну конфигурацию). Контроллеры тонкие: только Request → сервис → Response. PDO живёт исключительно в `Repositories/*` и `Support/Database`; сервисы работают через `Database::transaction()`, `/healthz` — через `Database::ping()`.

## Структура monorepo

```
/
├── apps/
│   ├── backend/
│   │   ├── public/index.php        # front controller
│   │   ├── src/
│   │   │   ├── Kernel.php          # bootstrap: config, DI, error handler
│   │   │   ├── Config/             # загрузка env + типизированный конфиг
│   │   │   ├── Http/               # Router, Request, Response, Json
│   │   │   ├── Middleware/         # RequestId, CorsMiddleware, AuthMiddleware,
│   │   │   │                       # RefreshCookieMiddleware, RateLimit (auth)
│   │   │   ├── Controllers/        # Health, Auth, Profile, Canvas, Note, Tag,
│   │   │   │                       # Access (доступ+инвайты), Attachment, Shared
│   │   │   ├── Services/           # AuthService, JwtService, RefreshTokenService, MailService,
│   │   │   │                       # AccessService (единая проверка прав),
│   │   │   │                       # CanvasService, NoteService, TagService,
│   │   │   │                       # LinkParserService, InvitationService,
│   │   │   │                       # GraphService (сборка /graph), ArchiveService, SearchService,
│   │   │   │                       # MarkdownRenderer (санитизация),
│   │   │   │                       # Storage/ (StorageInterface, S3Adapter, LocalAdapter)
│   │   │   ├── Repositories/       # PDO-репозитории по таблицам + *Interface
│   │   │   │                       # (контракты для DI и фейков, R09)
│   │   │   ├── Models/             # DTO-сущности (snake_case ↔ camelCase)
│   │   │   └── Support/            # Container + ContainerFactory (DI),
│   │   │                           # Database (PDO, транзакции, ping), Logger,
│   │   │                           # Validator, исключения (ApiException и др.)
│   │   ├── migrations/             # 0001_name.sql … (applied через schema_migrations)
│   │   ├── bin/migrate · bin/seed · bin/serve
│   │   ├── storage/                # LocalAdapter (gitignored)
│   │   ├── composer.json
│   │   └── Dockerfile
│   └── frontend/
│       └── src/
│           ├── api/                # http-клиент (fetch) + авто-refresh, модули API
│           ├── stores/             # auth, canvases, canvas(активный), notes, ui
│           ├── router/             # guards: requires-auth / guest-only
│           ├── locales/            # ru.json, en.json
│           ├── views/              # Landing, Auth/*, Dashboard, CanvasView,
│           │                       # SharedCanvas, Profile, NotFound
│           ├── components/
│           │   ├── canvas/         # CanvasBoard, NoteNode, ContextMenu,
│           │   │                   # TagMenu, ImportanceFilter, ArchivePanel,
│           │   │                   # CanvasSearch, edges/LinkEdge (стрелка связи)
│           │   ├── note/           # NoteEditorModal, ManifestForm,
│           │   │                   # NoteFilesSection, SharedNoteModal
│           │   ├── editor/         # Tiptap-обвязка + расширение WikiLink
│           │   ├── access/         # CanvasAccessDialog, ResourceAccessPanel
│           │   └── ui/             # Button, Modal, Toast, Dropdown… (свой CSS)
│           ├── composables/        # useGraph, useDropFiles, useDebounce,
│           │                       # useAccessGuard, useContextMenu
│           └── styles/             # дизайн-токены, base.css
├── docs/
├── docker-compose.yml
└── turbo.json · pnpm-workspace.yaml
```

## Ключевые потоки

### 1. Авторизация (без XSS-рисков)

```mermaid
sequenceDiagram
    participant U as Пользователь
    participant F as SPA
    participant B as Backend
    U->>F: логин (email+пароль)
    F->>B: POST /auth/login
    B-->>F: 200 {accessToken (15 мин)}<br/>Set-Cookie: vistynq_refresh (30 дн, httpOnly,<br/>Secure, SameSite=Lax, Path=/api/v1/auth/refresh)
    Note over F: access хранится только в памяти (Pinia),<br/>не в localStorage
    F->>B: GET /canvases (Authorization: Bearer access)
    B-->>F: 401 (токен истёк)
    F->>B: POST /auth/refresh (cookie автоматически)
    B->>B: проверка хеша refresh в БД,<br/>ротация: старый отозван, новый выдан
    B-->>F: 200 {accessToken} + новая refresh-кука
    F->>B: повтор исходного запроса
```

- Refresh-токен в БД хранится как SHA-256-хеш; ротация на каждом refresh; reuse детектируется → вся семья токенов отзывается.
- Logout: отзыв refresh в БД + сброс куки.
- CORS: `Access-Control-Allow-Origin: <конкретный origin>`, `Access-Control-Allow-Credentials: true`, разрешены заголовки `Authorization`, `Content-Type`.

### 2. Регистрация, смена email и письма

`POST /auth/register` → пользователь с `email_verified_at = null` → письмо со ссылкой на клиентский роут `/verify-email?token=…`, который вызывает `POST /auth/verify-email` с `{token}` в теле (токен не попадает в URL бэкенда и серверные логи — в URL он только для роутинга SPA). **Войти до подтверждения нельзя**: `POST /auth/login` отвечает 403 `EMAIL_NOT_VERIFIED`, refresh-кука не выдаётся. Поэтому у всех защищённых эндпоинтов подразумевается подтверждённый email, отдельной проверки «verified» нет.

Смена email (`PATCH /profile`): адрес записывается в `users.pending_email`, письмо с токеном (`purpose = email_change`) уходит на **новый** адрес; `email` меняется после `POST /auth/verify-email`. Пока адрес не подтверждён, пользователь остаётся верифицированным по старому.

При подтверждении email (регистрация) доступ **не** выдаётся: приглашения остаются `pending` и ждут явного решения в дашборде.

Reset-пароля: `POST /auth/forgot-password` (всегда 202, без утечки существования email) → письмо со ссылкой на клиентский роут `/reset-password?token=…` → `POST /auth/reset-password` (отзывает все refresh-токены). SMTP: PHPMailer; в dev — Mailpit.

### 3. Загрузка файлов (drop → S3)

```mermaid
sequenceDiagram
    participant F as SPA
    participant B as Backend
    participant M as MinIO
    F->>B: POST /notes/{id}/attachments (multipart)
    B->>B: проверка mime по содержимому и размера<br/>(image ≤5MB)
    B->>M: PutObject (ключ canvases/{canvasId}/notes/{noteId}/{uuid}.{ext})
    B-->>F: 201 {…attachment, url: presigned GET (1 ч)}
    F->>M: GET presigned url (картинка в тексте)
```

- Upload идёт **через бэкенд** (прокси), прямых presigned PUT не используем — проще валидация и права. Имя файла в ключ не попадает (только расширение), оригинальное имя хранится в БД.
- `.md/.txt` вложениями **не являются**: drop на канвас → `POST /canvases/{id}/notes/from-text` (multipart, содержимое файла → `bodyMd` новой заметки); drop в редактор → клиент читает файл и вставляет текст в курсор.
- Аватар: `POST /profile/avatar`, ключ `avatars/{userId}/{uuid}.{ext}`.
- Два S3-endpoint'а: `S3_ENDPOINT` (внутренний, Put/Delete/Head) и `S3_PUBLIC_ENDPOINT` (браузерный, только presign). SigV4 подписывает `Host`, поэтому ссылка, подписанная внутренним `minio:9000`, в браузере не откроется.
- `STORAGE_DRIVER=local` — fallback для локального запуска без MinIO: файлы лежат в `apps/backend/storage/` (gitignored), nginx отдаёт их по `/storage/{key}`. В проде и интеграционных тестах используется S3.
- `attachments.note_id` — `ON DELETE SET NULL`, поэтому при окончательном удалении заметки и удалении канваса строки `attachments` удаляются явно в той же транзакции; объекты S3 удаляются `StorageService` после коммита (ошибка S3 логируется, но не откатывает БД).

### 4. Косвенные ссылки (LinkParserService)

При `PUT /notes/{id}/body`: бэк парсит markdown-исходник регулярным разборщиком `[[target|label]]`, резолвит `target` (id заметки канваса или точное совпадение заголовка внутри канваса), пересоздаёт строки `indirect_links` для заметки в транзакции (повторяющаяся цель — одна строка). Фронт при вводе `[[` показывает автодополнение по заметкам канваса и вставляет канонический `[[uuid|Заголовок]]`. Разрывы/переименования заголовков отображаются при следующем парсинге.

При окончательном удалении заметки её входящие косвенные ссылки удаляются каскадом (`indirect_links.to_note_id ON DELETE CASCADE`). Ссылки на архивную заметку остаются в данных и не рендерятся, пока заметка в архиве; после восстановления связи возвращаются. Недоступные зрителю ссылки не рендерятся.

### 5. Проверка доступа (AccessService — единая точка)

Модель: владелец канваса = его создатель; автор заметки = создатель заметки (`notes.author_id`, метаданные). Остальные получают `viewer`/`editor` выдачей `canvas_access` на канвас — отдельных выдач на заметку нет. У канваса `access_level` = `private`/`public`, у заметки `visibility` = `public`/`private`.

```mermaid
flowchart TD
    A[Запрос к canvas/note] --> B{Заметка есть?}
    B -- нет --> N[404]
    B -- да --> C{Роль на канвасе?<br/>owner/editor/viewer}
    C -- нет --> F{Аноним, канвас public,<br/>маршрут /shared/*?}
    F -- да --> V0[viewer, только чтение]
    F -- нет --> N
    C -- да --> P{Заметка private?}
    P -- да --> Q{Автор или владелец канваса?}
    Q -- нет --> N
    Q -- да --> E[полный доступ]
    P -- нет --> R{editor канваса<br/>или автор?}
    R -- да --> E
    R -- нет --> V[viewer, только чтение]
```

- Роль на заметке = роль на канвасе; пользователь без доступа к канвасу получает **404** и на канвас, и на его заметки (в том числе на собственные — авторство остаётся метаданными).
- Приватная заметка видна только автору и владельцу канваса; права editor/viewer на канвас на неё не распространяются.
- Редактирует заметку: владелец канваса, editor канваса (если заметка `public`), автор (в пределах доступа к канвасу).
- Если ресурс пользователю вообще недоступен — **404** (не раскрываем существование); если виден, но прав не хватает — **403**.
- Публичная (`public`) сущность доступна анониму **только на чтение** через read-only маршруты `/shared/*`; на всех остальных маршрутах нужен Bearer.
- Приватность графа «ничего лишнего»: в выдаче канваса для зрителя отфильтровываются узлы и рёбра к недоступным заметкам; недоступный `[[wikilink]]` рендерится как обычный текст (без раскрытия факта существования).
- «Ссылка удалена» больше не используется: рёбра на архивные и удалённые заметки не попадают в граф; архивная заметка остаётся разрешимой на уровне данных и восстанавливается вместе со ссылками.
- Выдача доступа (`InvitationService`): приглашать можно только зарегистрированный email — создаётся `pending`-инвайт и письмо со ссылкой на дашборд; для неизвестного адреса — `422` без создания инвайта. Доступ появляется только после `POST /invitations/{id}/accept`; отказ переводит инвайт в `revoked`. Права на выдачу — только у владельца канваса.

### 6. Персистентность канваса

Позиции/размер нод (`x, y, width`) хранятся на заметке; патч отправляется дебаунсом (≈500 мс) `PATCH /canvases/{id}/nodes/{noteId}` после окончания перетаскивания/ресайза. Загрузка канваса — один запрос `GET /canvases/{id}/graph` (узлы + рёбра + теги + права текущего пользователя). Зум бесконечный — ограничение только мин/max масштаба Vue Flow (например 0.1–8).

## Конфигурация (env бэкенда)

| Переменная | Назначение |
|---|---|
| `APP_ENV`, `APP_URL`, `FRONTEND_URL` | режим, адреса (CORS, ссылки в письмах) |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS` | PostgreSQL |
| `JWT_SECRET`, `ACCESS_TTL=900`, `REFRESH_TTL=2592000` | токены |
| `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT` | внутренний (Put/Delete) и браузерный (presign) адрес S3/MinIO |
| `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_USE_PATH_STYLE=true`, `S3_PRESIGN_TTL=3600` | S3/MinIO и TTL ссылок |
| `STORAGE_DRIVER=s3`, `LOCAL_STORAGE_PATH=storage` | адаптер хранилища; `local` — dev/test fallback |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_ENCRYPTION`, `SMTP_TIMEOUT`, `MAIL_FROM` | почта (`SMTP_ENCRYPTION`: `starttls`/`ssl`, пусто — авто) |
| `COOKIE_DOMAIN` (опц.), `COOKIE_SECURE` | refresh-кука `vistynq_refresh` |

## XSS и рендер shared

`Services\MarkdownRenderer` — escape-first: любой пользовательский текст проходит через `htmlspecialchars`, HTML-теги генерируются только из закрытого whitelist, сырой HTML из `bodyMd` не проходит никогда. Ссылки `[text](url)` допускаются только с `http/https`, остальные остаются литералом. Недоступная или неразрешённая `[[wikilink]]`-цель рендерится plain text без `href`. Поэтому `bodyHtml` на `/shared` уже санитизирован сервером.

Клиент не должен доверять HTML из сети и обязан повторно санитизировать его перед `v-html`: `frontend/src/lib/sanitize.ts` (DOMPurify, whitelist под Tiptap) — точка интеграции для R28 (Tiptap) и R32. В текущем коде `v-html` нет: попап публичной заметки (`SharedNoteModal`) рендерит `bodyMd` через read-only `MarkdownEditor`, а не серверный `bodyHtml`; `sanitizeHtml` остаётся протестированной утилитой на случай будущих `v-html`.

## Ошибки и логирование

Единый обработчик: `ApiException {httpStatus, code, message, details}` → JSON `{error: {...}}`; непокрытые исключения → 500 `INTERNAL` (в prod без стека). Логирование — `Support\Logger` (DI), одна JSON-строка в stderr/stdout контейнера с `time`, `level`, `message`, `requestId` и `context`; уровень задаётся `LOG_LEVEL`. Секреты (токены, пароли, cookies, Authorization) редактируются regex-ами. `RequestIdMiddleware` сохраняет id в `Support\RequestContext`, откуда его читает логгер. Валидация входных параметров — точечная в Controllers через `Support\Validator`, без «магии».

## Тестирование

Единая позиция (см. `ROADMAP.md`, этап 3): все три уровня — в v1.

- Backend: PHPUnit — unit (AccessService, JwtService, Validator, ErrorHandler, LinkParserService) + интеграционные тесты на переносной test-postgres БД (R21, R22).
- Frontend: Vitest на клиентской логике (R33); e2e — Playwright против полного стека (R35, CI).
- `vue-tsc` входит в `pnpm build` и CI.

### Запуск backend-тестов (R21)

Требования на хосте: PHP ≥ 8.2 с расширениями `pdo_pgsql`, `sodium`, `curl`,
`fileinfo` и `simplexml` (Arch/CachyOS: `sudo pacman -S php-pgsql php-sodium`,
`.ini` — в `/etc/php/conf.d/`).

```bash
# 1. Изолированная тестовая БД и MinIO (не трогают dev-данные, порты 5433/9000)
#    minio-init создаёт бакеты vistynq-media и vistynq-test.
docker compose up -d test-postgres minio minio-init

# 2. Схема тестовой БД
cd apps/backend
DB_HOST=127.0.0.1 DB_PORT=5433 DB_NAME=vistynq_test php bin/migrate

# 3. Тесты (process env перебивает phpunit.xml и .env)
DB_HOST=127.0.0.1 DB_PORT=5433 DB_NAME=vistynq_test vendor/bin/phpunit
# или: composer test | composer test:unit | composer test:integration
```

Без test-postgres интеграция упадёт на подключении; без `pdo_pgsql`/`sodium`
юнит-тесты идут, интеграция скипается с сообщением. Storage-тесты R17 работают
только с реальным MinIO (бакет `vistynq-test`): при недоступном MinIO они
скипаются, а не подменяют адаптер временной папкой.

Интеграционный сценарий `tests/Integration/AuthFlowTest.php` покрывает
register → verify → login → refresh (ротация + reuse → 401) → logout → 401;
сценарии доступа (матрица прав, приватные заметки, архив), графа и ссылок идут на той же БД.
