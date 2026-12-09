# Vistynq — TODO

Рабочий чеклист по [ROADMAP.md](ROADMAP.md). Отмечай `[x]`, когда пункт сделан. Задача закрыта, когда выполнены все её пункты **и** критерий готовности.
Приоритеты: P0 критично · P1 важно · P2 желательно · P3 позже. В скобках — зависимости.

**Прогресс по этапам**:

- Этап 1 Основа: 7/7
- Этап 2 Backend: 12/13
- Этап 3 Backend-тесты: 1/2
- Этап 4 Frontend: 5/12
- Этап 5 Качество: 0/1
- Этап 6 Продакшн: 0/1
- Этап 7 Документация разработчика: 0/1

---

## Этап 1 — Основа (P0)

### R01 · Окружение (P0)

- [x] `docker-compose.yml`: postgres:15, minio + minio-init (бакет `vistynq-media`), mailpit
- [x] сервис `test-postgres` (порт 5433, БД `vistynq_test`)
- [x] инфраструктура в host network на `127.0.0.1` (postgres, test-postgres, minio, mailpit); backend/frontend — на хосте
- [x] `.env.example` в корне и `apps/backend/.env.example` со всеми переменными из architecture.md
- [x] `/healthz` возвращает `{"status":"ok"}`
- [x] **Критерий:** `docker compose up -d` поднимает инфраструктуру, после `pnpm dev` `curl :8000/api/v1/healthz` → ok

### R02 · Lefthook (P0)

- [x] исправить путь на `apps/backend/vendor/bin/php-cs-fixer` с `--config`
- [x] **Критерий:** стейдж `.php` не роняет хук — прогон подтверждён: `lefthook run pre-commit --commands format-php` (или `--files <файл>`) exit 0;

### R03 · PHP-скелет (P0, ← R01)

- [x] Config из env (типизированный)
- [x] error handler (`ApiException` → JSON `{error}`, 500 без стека в prod)
- [x] Router (fast-route), 404/405 → JSON
- [x] DI-контейнер (PSR-11)
- [x] middleware: CORS-whitelist, JSON-парсинг тела
- [x] `Support/Validator`, `Models/DTO`
- [x] `public/index.php` (front controller), `bin/serve`
- [x] **Критерий:** CORS preflight ок, валидация JSON-тел, prod-500 без стека

### R04 · Frontend-каркас (P0)

- [x] удалить scaffold create-vue (HelloWorld, TheWelcome, icons)
- [x] `index.html` (lang=ru, title «Vistynq»)
- [x] Vue Router + маршруты из ui-ux.md (заглушки, в т.ч. Landing на `/`, Dashboard на `/dashboard`, `/shared/canvas/:slug/note/:noteId`)
- [x] guards `requires-auth` и `guest-only`
- [x] Pinia: stores `auth`, `canvases`, `canvas`, `notes`, `ui`
- [x] http-клиент: Bearer, single-flight refresh, повтор запроса, повторный 401 = logout
- [x] **Критерий:** запрос с Bearer проходит, параллельные 401 не дублируют refresh

### R05 · Миграционный раннер + auth-схема (P0, ← R01, R03)

- [x] `bin/migrate`: `schema_migrations`, применение в транзакции, `--status`
- [x] `0001` + corrective-миграция `0004`: `users` (с `pending_email`), `refresh_tokens`, `auth_tokens` (purpose: email_verify / email_change / password_reset) + индексы

### R06 · CI-1 (P0, ← R02)

- [x] workflow: Node 22 + pnpm, composer install
- [x] `turbo check` (eslint, vue-tsc, prettier-check)
- [x] php-cs-fixer check
- [x] **Критерий:** зелёный на пустом PR

### R07 · Синхронизация доков (P0)

- [x] единая модель доступа (owner = author, одна роль editor, private/public)
- [x] camelCase в API и коде, snake_case в БД
- [x] verify-email через POST; смена email через `pendingEmail`
- [x] `data-model` ↔ `api` ↔ `openapi` ↔ `architecture` ↔ `ui-ux` ↔ `user-guide` согласованы
- [x] лендинг, ROADMAP и TODO обновлены

---

## Этап 2 — Backend (P1–P2)

### R08 · Миграции домена (P1, ← R05)

- [x] `canvases` (access_level private/public, public_slug, CHECK slug) — выровнено миграцией `0004` (public_link → public, CHECK `(access_level='public') = (public_slug IS NOT NULL)`)
- [x] `notes` (visibility, importance, is_relevant, x/y/width, deleted_at legacy) + индексы — `visibility` добавлен в `0004`, индекс `(author_id)` создан, активные/архивные partial-индексы — в `0011`
- [x] `tags`, `note_tags` (индекс `(tag_id)`)
- [x] `direct_links` (UNIQUE, CHECK from≠to)
- [x] `indirect_links` (`to_note_id` CASCADE, `link_label`, UNIQUE `(from_note_id, raw_target)`) — колонки и UNIQUE добавлены в `0004`; `ON DELETE CASCADE` и удаление legacy `deleted_target_id` — в `0011`
- [x] `deleted_notes` (canvas_id CASCADE) — legacy-таблица tombstone'ов, новые строки не создаются с `0011`
- [x] `canvas_access`, `note_access` (granted_by) — `granted_by` добавлен в `0004`
- [x] `invitations` (canvas_id/note_id, CHECK «ровно одно», статусы pending/accepted/revoked) — перенос из полиморфных `resource_*` и CHECK'и в `0004`
- [x] `attachments` (kind image/audio/avatar, note_id CASCADE) — CHECK без `text_import` и `note_id ON DELETE CASCADE` в `0004`

### R09 · Архитектура (P1, ← R03)

- [x] `*Interface` для всех репозиториев
- [x] `ContainerFactory` — единая точка биндингов
- [x] `Database::transaction()` и `Database::ping()`
- [x] маппинг snake_case ↔ camelCase в Models
- [x] тонкие контроллеры (Request → сервис → Response)

### R10 · Auth 1 (P1, ← R03, R05, R08, R09)

- [x] `POST /auth/register` (письмо верификации через PHPMailer → Mailpit)
- [x] `POST /auth/verify-email` (регистрация и смена email)
- [x] `POST /auth/resend-verification` (всегда 202)
- [x] `POST /auth/login` (argon2id; 403 `EMAIL_NOT_VERIFIED`; access-JWT HS256, TTL 900 с)
- [x] `GET /auth/me`
- [x] `PATCH /profile`

### R11 · Auth 2 (P1, ← R10)

- [x] refresh-кука `vistynq_refresh` (HttpOnly, Secure по env, SameSite=Lax, Path)
- [x] хэш SHA-256 + ротация + `family_id`
- [x] reuse-detection → отзыв всей семьи (401)
- [x] `POST /auth/logout`
- [x] `forgot-password` (всегда 202) и `reset-password` (отзыв всех refresh)
- [x] rate-limit на `/auth/*` → 429
- [x] **Критерий:** старый refresh отзывает семейство; 429 при превышении

### R12 · Права + канвасы (P1, ← R08, R09, R10)

- [x] `AccessService`: owner / editor / viewer, `visibility`, public-канвас — `visibility` учитывается в graph/archive/search и `GET /notes/{id}` (private: author/owner/note_access)
- [x] политика: нет доступа → 404, мало прав → 403
- [x] `POST/GET /canvases` (включая выданные, `myRole: none` для доступа только к заметкам): канвасы с одним `note_access`/авторством появляются в выдаче с `myRole: none` и открываются в graph (мутации → 403); `noteCount` — только видимые мне живые заметки, `updatedAt` отдаётся
- [x] `PATCH /canvases/{id}` и `DELETE` — только owner, hard delete каскадом (инвайты и вложения — каскадом/явно)
- [x] `GraphService`: один запрос без N+1, фильтрация недоступного
- [x] рёбра графа только между живыми заметками: архивные и удалённые цели не дают рёбер, отдельных состояний/пометок нет
- [x] **Критерий:** viewer не видит чужую приватную ноду и ребро к ней

### R13 · Заметки (P1, ← R12)

- [x] `POST /canvases/{id}/notes`
- [x] `POST /canvases/{id}/notes/from-text` (multipart `.md/.txt` ≤1 МБ): поле `file` + `title?`/`x?`/`y?`, тело → `bodyMd` + парсинг ссылок, 422 без файла / 415 чужое расширение / 413 >1 МБ
- [x] `GET /notes/{id}`, `PATCH /notes/{id}` (манифест: заголовок, важность, теги; архивная заметка read-only → 409)
- [x] `PUT /notes/{id}/body`
- [x] `PATCH /canvases/{id}/nodes/{noteId}` (x, y, width 120–800)
- [x] `POST /notes/{id}/archive` — архив сохраняет тело, теги, настройки, позицию, вложения и ссылки; `POST /notes/{id}/restore` — возврат на канвас
- [x] `DELETE /notes/{id}` — окончательное удаление активной заметки (вложения и ссылки на неё удаляются); `DELETE /notes/{id}/purge` — то же для архивной, 409 для активной
- [x] `GET /canvases/{id}/archive` — единый постраничный список `is_relevant=false`, без `section`; стёртые навсегда не попадают
- [x] `GET /canvases/{id}/search` (с `matchedTag`: null при совпадении заголовка, имя тега — при совпадении тега; ответ — `SearchHit`)

### R14 · Теги (P1, ← R12)

- [x] `GET/POST /canvases/{id}/tags`, `PATCH/DELETE /tags/{id}` (409 на дубль)
- [x] синхронизация `note_tags` в транзакции с манифестом
- [x] editor заметки может назначать существующие теги

### R15 · Ссылки backend (P2, ← R13)

- [x] `POST /links/direct` (409: дубль / разные канвасы / from = to)
- [x] `DELETE /links/direct/{id}`, `POST /links/direct/{id}/reverse`
- [x] `POST /canvases/{id}/notes/derive`
- [x] `LinkParserService`: разбор `[[target|label]]`, резолв по uuid и заголовку
- [x] пересоздание `indirect_links` в транзакции, дедуп по цели
- [x] табличные unit-тесты парсера

### R16 · Доступ и публикация backend (P2, ← R10, R12, R13)

- [x] `PUT /canvases/{id}/access-level` (новый slug / обнуление)
- [x] `PUT /notes/{id}/visibility`
- [x] `POST …/access/invite`: только для зарегистрированного email — создаётся/обновляется `pending`-инвайт + письмо; неизвестный адрес — `422`
- [x] `GET …/access`, `PATCH/DELETE …/access/{userId}`, `DELETE …/invitations/{invitationId}`
- [x] `GET /invitations`, `POST /invitations/{id}/accept`, `POST /invitations/{id}/decline`
- [x] только owner/author выдают и меняют доступ
- [x] `GET /shared/canvases/{slug}` (только публичные живые заметки, без архивных)
- [x] `GET /shared/canvases/{slug}/notes/{noteId}`

### R17 · Storage и файлы (P2, ← R08, R13)

- [x] `StorageInterface`, LocalAdapter, S3Adapter (aws-sdk)
- [x] проверка mime по содержимому (finfo) и лимитов (image 5 МБ, audio 25 МБ)
- [x] ключи `canvases/{canvasId}/notes/{noteId}/{uuid}.{ext}` и `avatars/{userId}/{uuid}.{ext}`
- [x] `POST /notes/{id}/attachments` (201 с `url`), `GET /attachments/{id}/url`, `DELETE /attachments/{id}`
- [x] `POST/DELETE /profile/avatar`
- [x] удаление объектов S3 после коммита при удалении заметки/канваса
- [x] интеграционные тесты на реальном MinIO (бакет `vistynq-test`)

### R18 · XSS (P2, ← R15, R16)

- [x] `MarkdownRenderer` с санитизацией (`bodyHtml` на `/shared`) — escape-first + adversarial-тесты (R18)
- [x] недоступные `[[wikilinks]]` → plain text
- [x] DOMPurify на `/shared` (R32) — helper `frontend/src/lib/sanitize.ts` и тесты готовы; в Tiptap (R28) не требуется: редактор грузит markdown через парсер `@tiptap/markdown`, а не через `v-html`/сырой HTML

### R19 · Пагинация (P2, ← R12, R13)

- [x] `page`/`perPage` (1/50, максимум 200) для `/canvases`, search, archive; невалидные значения → 422
- [x] формат `{items, page, perPage, total}`; openapi и api.md синхронизированы
- [x] индексы пагинации: `migrations/0005_pagination_indexes.sql` (`canvases.created_at,id`, `notes.deleted_at,id`)

### R20 · Логирование (P2, ← R03)

- [x] `RequestId` middleware — эхо валидного `X-Request-Id` или uuid v4 на каждом ответе (включая ошибки), атрибут `requestId`
- [x] Logger: DI-инстанс, одна JSON-строка в stderr, `requestId` из `RequestContext`, редакция секретов, `LOG_LEVEL` (все `error_log` в `src/` заменены)

---

## Этап 3 — Backend-тесты (P1)

### R21 · Тесты 1 (P1, ← R09, R11)

- [x] PHPUnit настроен, `composer test`, `test:unit`, `test:integration`
- [x] unit: JwtService, Validator, ErrorHandler
- [x] интеграция: register → verify → login → refresh (ротация + reuse → 401) → logout — verify-шаг выполняется токеном из Mailpit; login до verify покрыт 403 `EMAIL_NOT_VERIFIED`

### R22 · Тесты 2 (P1, ← R15, R16, R21)

- [x] матрица прав: owner / editor канваса / editor заметки / viewer / аноним
- [x] приватные заметки не видны (и ссылки на них)
- [x] graph-фильтрация: архивные и удалённые заметки не попадают в узлы, рёбра только между живыми
- [x] 404 vs 403
- [x] окончательное удаление: вложения и ссылки удаляются, восстановление невозможно; архив сохраняет данные и ссылки
- [x] pending-инвайты, принятие/отклонение в дашборде, отсутствие автоматической выдачи после подтверждения email

---

## Этап 4 — Frontend (P1–P3)

### R23 · Frontend базовый (P1, ← R04, R11, R12, R19)

- [x] auth-экраны: логин, регистрация, верификация, забыли/сброс пароля
- [x] «письмо не пришло» → resend на странице входа
- [x] Landing на `/` (описание, кнопки Войти/Регистрация / «Открыть дашборд»)
- [x] Dashboard: карточки, бейджи роли и «публичный», постраничный список
- [x] Profile: имя, email с `pendingEmail`
- [x] toasts (ошибки/предупреждения, сеть, «Сессия истекла»)
- [x] CanvasView read-only: скелетон, empty-state, retry-баннер

### R24 · Структура frontend (P2, ← R04, R23)

- [x] composables: `useDebounce`, `useContextMenu`, `useDropFiles`, `useGraph`, `useAccessGuard` (и `useToast`)
- [x] типизированные api-модули по openapi (`auth`, `profile`, `canvas`, `notes`, `tags`, `links`, `access`, `attachments`, `shared` + `http/types/errors/notify`)

### R25 · Vue Flow 1 (P2, ← R23, R12)

- [x] скелет канваса: `CanvasBoard.vue` + маппинг графа через `useGraph`, страница `CanvasViewPage` — оркестрация
- [x] рендер нод и рёбер из `/graph`, стили нод по важности, рёбер (прямые/косвенные)
- [x] явный зум и панорама (колесо — панорама, Ctrl+колесо — зум к курсору, Space+drag — панорама)

### R26 · Vue Flow 2 (P2, ← R25)

- [x] drag и resize нод (по правам: owner/author/editor канваса), ширина 120–800
- [x] PATCH позиций с дебаунсом 500 мс (flush на завершение жеста)

### R27 · Vue Flow 3 (P2, ← R26, R14)

- [x] контекстное меню по правам (editor канваса — полное, viewer/только заметка — «Открыть»; R28 подключён, R29–R32 — хуки/заглушки)
- [x] фильтр важности и подсветка тегов (локально)
- [x] меню тегов, CRUD тегов (≥editor канваса)
- [x] поиск и центрирование камеры (выбор результата показывает ноду при активных фильтрах)

### R28 · Редактор заметки (P2, ← R25, R13, R14)

- [x] панель `UiSheet` (справа/слева, выбор сохраняется в localStorage), открытие двойным кликом по ноде и через «Открыть» в контекстном меню; `ManifestForm` (заголовок, важность, теги, актуальность)
- [x] переключатель видимости через `PUT /access/notes/{id}/visibility` и кнопка «Доступ» (заглушка с тостом до R32)
- [x] Tiptap-редактор markdown с защитой `[[wikilinks]]` от экранирования (`@tiptap/markdown`)
- [x] live-preview разметки как в Obsidian: плагин `sourceMarkers` + псевдоэлементы — ссылки `[текст](url)` и автолинки (во всех текстблоках), маркеры списков (`-`, `1.`), цитата `>`, открывающая `` ``` `` над код-блоком и небезопасные зазоры вложенной разметки — всегда в правке; панель тулбара удалена (форматирование — прямой ввод, `markdownLinks: true`), картинки — drag&drop/paste
- [x] расширение live-preview: заголовки h4–h6 (раньше молча терялись в абзац вместе с `####`), чек-листы `- [ ]`/`- [x]` (`TaskList`/`TaskItem`), таблицы GFM (`@tiptap/extension-table`, round-trip с выравниванием); бэкспейс на границе инлайн-маркера удаляет предыдущий символ, если слева обычный текст, и снимает форматирование только при маркированном контексте или в начале блока
- [x] Shift/Ctrl+Enter в заголовке = обычный Enter (`handleSmartEnter`): hardBreak оставлял остаток строки внутри узла заголовка — шрифт заголовка на «новой строке» и расхождение структуры при перезагрузке
- [x] маркеры синтаксиса — настоящие узлы-атомы (`mdMarker` + `markerSync` + `smartMarkerKeys`): `#` заголовков и `**`/`*`/`~~`/`` ` `` всегда видны в правке, каждый маркер — позиция курсора (стрелки/клик как в обычном тексте); удаление не ломает конструкцию: смежные с `#` Backspace/Delete понижают уровень заголовка, смежные с инлайн-марком — снимают форматирование с прогона (текст остаётся). Маркеры — производное состояние: пересчёт на каждой транзакции (`appendTransaction`, `addToHistory: false`, идемпотентно), в копируемый HTML не попадают (`transformCopied`), в read-only скрыты; round-trip markdown байт-в-байт не меняется (вложенные разметки получают псевдоэлементы вместо атомов — иначе атом поставил бы лишнюю границу и разорвал ранг)
- [x] «Сохранить»: PATCH манифеста → PUT тела → PUT видимости (только изменённые поля, панель остаётся открытой при ошибке); после сохранения — тихий рефреш графа для тела/тегов/актуальности
- [x] read-only режим для viewer/удалённой заметки, guard закрытия с несохранённым черновиком
- [x] unit-тесты (markdown/draft/mapping/side) + E2E-сценарий `note-editor.spec.ts`

### R29 · Архив-панель (P2, ← R27, R13)

- [x] единый список архива (постранично, `perPage=20`), кнопка «Архив» для ≥editor; пагинация, состояния загрузки/ошибки/пусто
- [x] единый список архива (постранично, `perPage=20`), кнопка «Архив» для ≥editor; пагинация, состояния загрузки/ошибки/пусто
- [x] «Вернуть» и «Стереть навсегда» с подтверждением (inline в строке); после мутаций — тихий рефреш графа + синхронизация позиций; unit-тесты + E2E-сценарий `archive-panel.spec.ts`

### R30 · Ссылки UI (P2, ← R27, R15, R28)

- [x] режим связывания («Ссылка на другую заметку…»)
- [x] «Создать от этой заметку»
- [x] ПКМ по прямой связи (развернуть/удалить), Del
- [x] стили живых связей; «ссылка удалена» и кнопка «восстановить» удалены вместе с tombstone-семантикой
- [x] расширение Tiptap `WikiLink` + автодополнение `[[`
- [x] кликабельные `[[wikilink]]` в попапе редактора: Ctrl+клик (обычный — в read-only) открывает цель в том же попапе, кнопка «назад» с историей, диалог при несохранённом черновике; сброс истории при закрытии

### R31 · Файлы UI (P2, ← R17, R28)

- [x] drop `.md/.txt` на канвас → `from-text`
- [x] drop в редактор: картинка, аудио (плеер), `.md/.txt` → текст в курсор
- [x] прогресс загрузки, тосты ошибок
- [x] аватар в профиле

### R32 · Доступ UI (P2, ← R16, R18, R25)

- [x] диалог «Доступ» канваса: «Только я» / «Публичная ссылка», копирование URL
- [x] выдача по email с ролью, список участников и ожидающих, смена роли, отзыв
- [x] диалог «Доступ» заметки + переключатель public/private
- [x] `SharedCanvas` и `SharedNote` (read-only, баннер) — публичные read-only страницы с загрузкой данных, баннером и fallback-состояниями

### R33 · Vitest (P2, ← R24, R30)

- [x] парсер `[[...]]` на клиенте — unit-тесты `parseWikiLinkText`, tokenizer/parseMarkdown/renderMarkdown/renderHTML/attrs, Editor+Markdown smoke и node view через `@vue/test-utils`
- [x] stores — уверенное покрытие auth/canvases/canvas/notes/ui (actions, state, ошибки, edge cases)
- [x] guard-логика — полная матрица ролей/прав, owner-by-id, myRole приоритет, реактивный note arg, отсутствие контекста

### R34 · i18n, hotkeys, полировка (P3, ← R29–R32)

- [x] все строки через `t('…')`, словари `ru.json` / `en.json` (инфраструктура `vue-i18n`, namespace-словари, миграция экранов/компонентов/сервисов, тестов и комментариев)
- [x] переключатель языка в шапке и профиле
- [x] горячие клавиши: Del, Ctrl+F, Esc
- [x] ревизия пустых/загрузочных/ошибочных состояний

---

## Этап 5 — Качество (P1)

### R35 · CI-2 (P1, ← R22, R32, R33)

- [x] phpunit в Actions (сервис test-postgres)
- [x] vitest
- [ ] playwright + e2e `register → verify → canvas → note → link → public link` — частично: шаг verify (login → 403 → токен из Mailpit → verify) добавлен; шаги «link» и «public link» остаются `test.skip`
- [x] gitleaks secret-scan
- [x] openapi-check (валидация спецификации)

---

## Этап 6 — Продакшн (P3)

### R36 · Продакшн (P3, ← R01, R35)

- [x] `apps/backend/Dockerfile` — multi-stage: Composer `--no-dev` + PHP-FPM runtime
- [x] статика SPA за nginx (`docker/nginx/app.conf`, медиа-прокси `media.conf`)
- [x] healthcheck (`/healthz`), security headers, real-IP от Cloudflare
- [x] прод-параметры (домен, S3 public endpoint, SMTP) — только в серверном `.env.production`
- [x] документация: [deployment.md](deployment.md)
- [ ] nginx `limit_req` на edge (rate limiting сейчас в приложении)
- [ ] тег-релизы и CD-workflow

---

## Этап 7 — Документация разработчика (P3)

### R37 · Dev-docs (P3, ← R06)

- [ ] `CONTRIBUTING.md`, env-справочник — частично: нет CONTRIBUTING.md
- [ ] `docs/ADR`
- [ ] `Makefile`, turbo `test` — частично: turbo `test` есть, Makefile нет
- [x] `apps/frontend/README.md` (npm → pnpm)
- [ ] PHP-lint в корневом `turbo check` — частично: не включён (в `apps/backend/package.json` только `dev`)
