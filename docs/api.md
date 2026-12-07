# API Reference (REST, JSON)

База: `/api/v1`. Ответы — `application/json; charset=utf-8`. Авторизация — `Authorization: Bearer <access>`; refresh живёт в httpOnly-cookie `vistynq_refresh` и не виден JS. Полная машинная спецификация — [openapi.yaml](openapi.yaml).

## Соглашения

- **Имена полей в JSON — `camelCase`** (`displayName`, `perPage`, `bodyMd`, `fromNoteId`). В БД — `snake_case`, см. [data-model.md](data-model.md).
- Даты — ISO 8601 UTC. Id — uuid.
- Пагинация (`/canvases`, `/canvases/{id}/search`, `/canvases/{id}/archive`): `?page=1&perPage=50` (по умолчанию 1 и 50, максимум 200), ответ `{items, page, perPage, total}`. Невалидные `page`/`perPage` → `422 VALIDATION_FAILED`; страница за пределами общего числа элементов возвращает пустой `items` при прежнем `total`.
- Остальные списки (теги, участники доступа) — плоские массивы.
- Ошибки — единый формат:

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Проверьте поля формы", "details": { "email": ["некорректный email"] } } }
```

| HTTP | code | Когда |
|---|---|---|
| 400 | `BAD_REQUEST` | битый JSON/параметры |
| 401 | `UNAUTHORIZED` / `TOKEN_EXPIRED` | нет/невалиден/истёк access |
| 403 | `FORBIDDEN` | ресурс виден, но прав на действие недостаточно |
| 403 | `EMAIL_NOT_VERIFIED` | только `POST /auth/login`: email не подтверждён |
| 404 | `NOT_FOUND` | не найдено **или недоступно** (чтобы не раскрывать существование) |
| 409 | `CONFLICT` | уникальность (email, имя тега, ссылка), заметки из разных канвасов |
| 410 | `GONE` | токен протух |
| 413 | `PAYLOAD_TOO_LARGE` | файл больше лимита |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | недопустимый mime |
| 422 | `VALIDATION_FAILED` | валидация |
| 429 | `TOO_MANY_REQUESTS` | throttling `/auth/*` |
| 500 | `INTERNAL` | необработанная ошибка (без стека в prod) |

**Политика 403/404.** Если у пользователя нет доступа к ресурсу вообще — всегда `404`. `403` — только когда ресурс ему виден (например, viewer пытается редактировать).

## Роли и права

- **owner** — владелец канваса (создатель). Полные права на канвас и все его заметки.
- **editor / viewer** — роль, выданная владельцем канваса (`canvas_access`).
- В таблицах ниже:
  - **≥editor канваса** = owner канваса или editor канваса;
  - **≥viewer** = любой, у кого есть доступ к канвасу (для заметки — с учётом её `visibility`);
  - **редактор заметки** = owner канваса ∪ editor канваса (для editor — если заметка `public` или он её автор); роль viewer на канвасе не даёт правки **даже собственных** заметок (колонка viewer в матрице действует и для автора);
  - **owner/author** = владелец канваса / автор заметки.
- Приватная заметка (`visibility: private`) доступна только автору и владельцу канваса; права editor/viewer на канвас на неё **не** распространяются.
- Выдачи доступа к отдельной заметке нет: после выхода из канваса автор получает `404` и на канвас, и на свои заметки (авторство остаётся метаданными).
- Пользователь без подтверждённого email войти не может, поэтому отдельной роли «неподтверждённый» у защищённых эндпоинтов нет.

## Системные

| Метод | Путь | Описание |
|---|---|---|
| GET | `/healthz` | `{"status":"ok"}` (с проверкой БД через `Database::ping()`); без авторизации |

## Auth и профиль

| Метод | Путь | Доступ | Описание |
|---|---|---|---|
| POST | `/auth/register` | все | `{email, password, displayName}` → 201; письмо верификации; refresh-кука **не** выдаётся. 409 — email занят |
| POST | `/auth/verify-email` | все | `{token}` → 200 `{ok:true}`. Подтверждает и регистрацию, и смену email; 410 если токен протух. Инвайты на этот email остаются `pending` до принятия в дашборде |
| POST | `/auth/resend-verification` | все | `{email}` → всегда 202 |
| POST | `/auth/login` | все | `{email, password}` → 200 `{user, accessToken, accessTokenExpiresIn}` + Set-Cookie refresh; 401 — неверные данные; 403 `EMAIL_NOT_VERIFIED` (UI предлагает «письмо не пришло?» → resend) |
| POST | `/auth/refresh` | cookie | Ротация: `{user, accessToken, accessTokenExpiresIn}` + новая кука; reuse → отзыв всей family (401) |
| POST | `/auth/logout` | auth | отзывает refresh-семью, сбрасывает куку → 200 `{ok:true}` |
| POST | `/auth/forgot-password` | все | `{email}` → всегда 202; письмо со ссылкой на клиентский роут `/reset-password?token=` |
| POST | `/auth/reset-password` | все | `{token, password}` → 200 `{ok:true}`, отзывает все refresh; 410 если токен протух |
| GET | `/auth/me` | auth | текущий пользователь |
| PATCH | `/profile` | auth | `{displayName?, email?}` → 200 User. Смена email: письмо на **новый** адрес, в ответе `pendingEmail`; `email` меняется после подтверждения; 409 — адрес занят |
| POST | `/profile/avatar` | auth | multipart `file` (image ≤5 МБ) → 201 `{avatarUrl}` |
| DELETE | `/profile/avatar` | auth | → 204 |

## Канвасы

| Метод | Путь | Доступ | Описание |
|---|---|---|---|
| GET | `/canvases` | auth | мои канвасы и те, к которым мне выдан доступ; `{items,...}`; у каждого `noteCount` — число доступных мне живых заметок, `updatedAt`, `access.myRole` |
| POST | `/canvases` | auth | `{title}` → 201 |
| GET | `/canvases/{id}/graph` | ≥viewer | загрузка канваса целиком (см. ниже) |
| PATCH | `/canvases/{id}` | **owner** | `{title?}`; пустое тело — no-op |
| DELETE | `/canvases/{id}` | owner | hard delete с каскадом (заметки, ссылки, теги, доступы, инвайты, вложения) → 204 |
| PATCH | `/canvases/{id}/nodes/{noteId}` | ≥editor канваса | `{x?, y?, width?, height?}` (width 40..400, height 40..400) → 204; дебаунс на клиенте; `height` отсутствует/`null` — высота не меняется |
| GET | `/canvases/{id}/search?q=&page=&perPage=` | ≥viewer | совпадения по заголовкам и тегам доступных заметок: `{items:[{id,title,importance,matchedTag}]}` |
| GET | `/canvases/{id}/archive?page=&perPage=` | ≥editor канваса | единый список архивных заметок (`is_relevant=false`) → `{items:[Note],...}`; стёртые навсегда сюда не попадают |

### `GET /canvases/{id}/graph` — 200

```json
{
  "canvas": { "id": "...", "title": "Рабочее", "ownerId": "...",
              "access": {"level":"private","publicSlug":null,"myRole":"owner"},
              "createdAt": "2026-11-02T10:00:00+00:00", "updatedAt": "2026-11-02T10:00:00+00:00" },
  "nodes": [
    { "id": "note-uuid", "title": "GPT vs LLama", "importance": 4, "isRelevant": true, "visibility": "public",
      "x": 120, "y": 80, "width": 220, "height": null, "deletedAt": null, "tagIds": ["tag-uuid"], "authorId": "..." }
  ],
  "edges": [
    { "id": "il-uuid",   "type": "indirect", "from": "a", "to": "b" },
    { "id": "il-uuid-2", "type": "indirect", "from": "a", "to": "c" }
  ],
  "tags": [ { "id": "tag-uuid", "name": "ml", "color": "#7c3aed" } ]
}
```

Правила выдачи:
- В `nodes` попадают только живые (не архивные и не удалённые) заметки, которые пользователь может читать. Архивная заметка (`isRelevant=false`) в граф не попадает вовсе. `access.publicSlug` виден только владельцу.
- Ребро `indirect` — обе заметки живы и доступны пользователю. Ребро с архивным, удалённым или недоступным концом **исключается из ответа целиком**.
- Прямых связей note→note в продукте нет — все рёбра `indirect` (`[[wikilink]]` из текста заметки).
- Отдельных состояний и подписей у рёбер нет: `to` всегда указывает на существующую живую заметку.

## Заметки

| Метод | Путь | Доступ | Описание |
|---|---|---|---|
| POST | `/canvases/{id}/notes` | ≥editor канваса | `{title?, x?, y?, height?}` (height 40..400, отсутствует/null — авто по контенту) → 201 Note (автор — вызывающий; `visibility: public`); UI при создании передаёт автоимя «Заметка N» (`note.autoTitle`, макс. номер + 1) и `height: 60`, без `title` на бэкенде — «Без названия» |
| POST | `/canvases/{id}/notes/from-text` | ≥editor канваса | multipart: `file` (.md/.txt ≤1 МБ), поля `title?`, `x?`, `y?`, `height?` → 201 Note; тело файла → `bodyMd`, заголовок — из поля, иначе из имени файла |
| GET | `/notes/{id}` | ≥viewer | 200 NoteDetail — плоский объект: Note + `{bodyMd, myRole, attachments}`; `myRole` — роль по доступу к канвасу либо `author` для автора заметки; `attachments` — файлы заметки (image/audio) с актуальным `url` |
| PATCH | `/notes/{id}` | редактор заметки | манифест: `{title?, importance?, tagIds?}` → 200 NoteDetail; архивная заметка редактируется до восстановления (без 409); `tagIds` — только существующие теги этого канваса |
| PUT | `/notes/{id}/body` | редактор заметки | `{bodyMd}` → 200 NoteDetail; сервер перепарсит `indirect_links`; архивная заметка редактируется до восстановления |
| DELETE | `/notes/{id}` | owner/author, ≥editor канваса | окончательное удаление активной заметки (+ вложения и все ссылки на неё) → 204; архивная → 409 |
| POST | `/notes/{id}/archive` | owner/author, ≥editor канваса | поместить в архив → 200 Note; данные, позиция, вложения и ссылки сохраняются, заметка исчезает с канваса и из поиска |
| POST | `/notes/{id}/restore` | owner/author, ≥editor канваса | вернуть из архива с прежними данными, позицией и ссылками → 200 Note; стёртая навсегда либо недоступная → 404 |
| DELETE | `/notes/{id}/purge` | owner/author, ≥editor канваса | окончательно стереть только архивную заметку (+ вложения и все ссылки на неё) → 204; активная → 409; viewer → 403 |
| POST | `/notes/link-status` | ≥viewer канваса | `{canvasId, targets[]}` → 200 `{statuses: {цель: active\|archived\|unavailable}}` — статусы целей `[[wikilink]]` для цвета капсул редактора (синяя/жёлтая/красная); цели trim+dedupe, ≤100 за запрос и ≤200 симв.; без совпадения — unavailable (причина не раскрывается); канвас без прав на чтение — 404 |

Видимость заметки (`visibility`) меняется отдельным вызовом — см. «Доступ».

## Теги (per-canvas)

| Метод | Путь | Доступ |
|---|---|---|
| GET | `/canvases/{id}/tags` | ≥viewer — `[{id, name, color}]`, по имени |
| POST | `/canvases/{id}/tags` | ≥editor канваса — `{name, color?}` → 201; цвет `#rrggbb`; 409 при дубле имени без учёта регистра |
| PATCH | `/tags/{id}` | ≥editor канваса — `{name?, color?}` → 200; переименование видно на всех заметках сразу; пустое тело — no-op |
| DELETE | `/tags/{id}` | ≥editor канваса → 204 — hard delete, тег снимается со всех заметок (каскад `note_tags`) |

## Ссылки

Отдельных write-эндпоинтов для связей нет: связи создаются/удаляются только через `PUT /notes/{id}/body` — сервер парсит `[[wikilink]]` и пересоздаёт строки `indirect_links` (см. «Заметки»). Прямые связи note→note (`POST /links/direct`, `reverse`, `derive`) удалены из API.

## Доступ

Выдаёт и меняет доступ только **owner** канваса. Видимость заметки (`PUT /notes/{id}/visibility`) меняет владелец канваса или автор заметки.

Исключение — **самовыход**: участник канваса (editor/viewer) может отозвать собственный доступ через `DELETE /canvases/{id}/access/{userId}`; владелец отозвать себя не может. После самовыхода канвас исчезает из дашборда, а бывший участник (включая автора своих заметок) получает `404` на канвас и на его заметки; авторство остаётся в метаданных заметки.

**Канвас**

| Метод | Путь | Описание |
|---|---|---|
| GET | `/canvases/{id}/access` | список участников и ожидающих инвайтов: `[{userId, email, role, pending, invitationId}]` |
| PUT | `/canvases/{id}/access-level` | `{level: private\|public}` → 200 `{level, publicSlug}`; `public` генерирует новый slug, `private` обнуляет |
| POST | `/canvases/{id}/access/invite` | `{email, role}` → 201 `{status: pending}` |
| PATCH | `/canvases/{id}/access/{userId}` | `{role}` → 204 |
| DELETE | `/canvases/{id}/access/{userId}` | отозвать → 204; актор — owner (чужой участник) или сам участник (self-revoke) |
| DELETE | `/canvases/{id}/invitations/{invitationId}` | отозвать ожидающий инвайт → 204 |

**Заметка** — только видимость (отдельных доступов/инвайтов на заметку нет):

| Метод | Путь | Описание |
|---|---|---|
| PUT | `/notes/{id}/visibility` | `{visibility: public\|private}` → 200 `{visibility}`; актор — owner канваса или автор заметки |

**Как работает приглашение (`access/invite`):**
- приглашать можно только зарегистрированный адрес: для него создаётся или обновляется `pending`-инвайт (`status: pending`), письмо ведёт в дашборд, где приглашение можно принять или отклонить; доступ сразу **не** выдаётся;
- если аккаунта с таким email нет — `422` (`details.email`), инвайт не создаётся и письмо не отправляется;
- принятие (`POST /invitations/{id}/accept`) создаёт строку `canvas_access` и переводит инвайт в `accepted`, отклонение (`POST /invitations/{id}/decline`) — в `revoked`;
- повторная выдача уже существующего доступа → `409`; приглашение самого себя или владельца канваса → `422`.

**Мои приглашения**

| Метод | Путь | Описание |
|---|---|---|
| GET | `/invitations` | `[{id, canvasId, title, role, invitedByName, createdAt}]` — pending-приглашения текущего пользователя |
| POST | `/invitations/{id}/accept` | принять → 200 `{canvasId}`, доступ выдаётся сразу; 404 если инвайт не ваш или уже обработан |
| POST | `/invitations/{id}/decline` | отклонить → 204; 404 если инвайт не ваш или уже обработан |

## Файлы

| Метод | Путь | Доступ | Описание |
|---|---|---|---|
| POST | `/notes/{id}/attachments` | редактор заметки | multipart `file` (image png/jpg/gif/webp ≤5 МБ, audio mp3/ogg/wav ≤25 МБ) → 201 Attachment (с полем `url` — presigned GET); 413 / 415 |
| GET | `/attachments/{id}/url` | ≥viewer заметки | `{url, expiresIn}` — свежий presigned GET (TTL `S3_PRESIGN_TTL`, по умолчанию 3600 с) |
| DELETE | `/attachments/{id}` | редактор заметки | удалить объект в S3 + строку → 204 |

Mime определяется по содержимому (finfo), клиентские `Content-Type` и расширение игнорируются; SVG/HTML не принимаются. Ключ объекта — `canvases/{canvasId}/notes/{noteId}/{uuid}.{ext}`, оригинальное имя хранится только в БД. Вложения архивной заметки доступны (URL, загрузка и удаление — как у активной); архив сохраняет объекты, окончательное удаление заметки и удаление канваса — удаляют их после коммита БД.

Аватар загружается через `/profile/avatar` (только изображения ≤5 МБ): `201 {avatarUrl}`, повторная загрузка заменяет старый объект, `DELETE` идемпотентен (204). Публичный JSON `User` отдаёт `avatarUrl` (presigned, `null` без аватара), внутренний `avatarAttachmentId` наружу не попадает. `.md/.txt` вложениями не становятся: на канвас — `notes/from-text`, в редактор — клиент читает файл и вставляет текст.

## Публичный доступ (анонимы, только чтение)

| Метод | Путь | Описание |
|---|---|---|
| GET | `/shared/canvases/{slug}` | тот же `graph`, но только публичные живые заметки, без архивных и без `access`-деталей; 404 если канвас не `public` |
| GET | `/shared/canvases/{slug}/notes/{noteId}` | `{note, bodyHtml}` — публичная заметка публичного канваса со статичным рендером markdown; недоступные `[[wikilinks]]` → plain text; 404 для приватных и архивных |

`bodyHtml` уже прошёл серверную escape-first санитизацию: сырой HTML из `bodyMd` не проходит, ссылки — только `http/https`, недоступные wikilinks остаются plain text. Клиент всё равно обязан прогнать HTML через DOMPurify перед вставкой в DOM (R18/R28/R32).

Анонимы не ходят в `/canvases/*` и `/notes/*`: эти маршруты всегда требуют Bearer, а недействительный Bearer — 401.

## Матрица прав (сводно)

| Действие | owner / author | editor (канвас) | viewer | аноним (public) |
|---|---|---|---|---|
| Загрузить/смотреть канвас | ✔ | ✔ | ✔ | ✔ (read-only, публичные заметки) |
| Двигать/ресайзить ноды | ✔ (в своём канвасе) | ✔ | ✖ | ✖ |
| Создавать заметки | ✔ | ✔ | ✖ | ✖ |
| Редактировать манифест/тело заметки | ✔ (любую в своём канвасе) | ✔ (публичные²) | ✖ | ✖ |
| Архивировать, восстановить, стереть навсегда | ✔ | ✔ (публичные²) | ✖ | ✖ |
| Прямые линки (создать/удалить/развернуть) | ✔ | ✔ | ✖ | ✖ |
| Теги: создать/переименовать/удалить | ✔ | ✔ | ✖ | ✖ |
| Теги: назначить заметке | ✔ (в своём канвасе) | ✔ | ✖ | ✖ |
| Файлы заметки (upload/delete) | ✔ | ✔ (публичные²) | ✖ | ✖ |
| Доступы, инвайты, публичная ссылка | ✔ (только владелец) | ✖ | ✖ | — |
| Видимость заметки | ✔ (владелец и автор) | ✖ | ✖ | — |
| Отказаться от доступа к канвасу (self-revoke) | ✖ (владелец остаётся) | ✔ | ✔ | — |
| Переименовать / удалить канвас | ✔ (только владелец) | ✖ | ✖ | ✖ |

² приватные заметки других людей editor/viewer канваса не видят и не правят: только автор и владелец канваса.
