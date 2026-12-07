# Модель данных

PostgreSQL ≥ 15. Все id — `uuid` (`gen_random_uuid()`), время — `timestamptz` (по умолчанию `now()`). `citext` — для email и имён тегов (уникальность без учёта регистра).

**Именование.** В БД — `snake_case` (таблицы, колонки). В JSON API, TypeScript и остальном коде проекта — `camelCase`. Преобразование — только в слое Repositories/Models (DTO → `toArray()`), SQL и JSON-ключи друг в друга напрямую не просачиваются.

## Роли и права (модель данных)

- **Владелец канваса** (`canvases.owner_id`) и **автор заметки** (`notes.author_id`) — создатель ресурса. Владелец хранится не в таблицах доступа и имеет полные права на все заметки своего канваса. Авторство — метаданные заметки: оно сохраняется и после выхода автора из канваса, но полных прав без доступа к канвасу не даёт.
- Остальные получают доступ выдачей `canvas_access` с ролью `viewer` или `editor` (отдельных выдач на заметку нет).
- **Канвас**: `access_level` = `private` (только владелец и приглашённые) | `public` (любой по публичной ссылке, только чтение).
- **Заметка**: `visibility` = `public` | `private`.
  - `public` (по умолчанию) — заметка видна всем, кто имеет доступ к канвасу (при публичном канвасе — и анонимам, только чтение);
  - `private` — только автор и владелец канваса.

## Таблицы

### users

| Поле | Тип | Описание |
|---|---|---|
| id | uuid PK | |
| email | citext UNIQUE NOT NULL | логин |
| pending_email | citext NULL | новый email, ожидающий подтверждения (partial UNIQUE WHERE NOT NULL) |
| password_hash | text NOT NULL | `password_hash(PASSWORD_ARGON2ID)` |
| display_name | text NOT NULL | имя для UI |
| avatar_attachment_id | uuid NULL FK → attachments ON DELETE SET NULL | аватар |
| email_verified_at | timestamptz NULL | null = не верифицирован (войти нельзя) |
| created_at / updated_at | timestamptz | |

Смена email: `pending_email` ← новый адрес, письмо уходит на него; `email` меняется только после подтверждения токена. Пользователь остаётся верифицированным по старому адресу, поэтому не может заблокировать себя опечаткой.

### refresh_tokens

| Поле | Тип | Описание |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → users ON DELETE CASCADE | |
| token_hash | char(64) UNIQUE | SHA-256 от токена |
| family_id | uuid | группа ротации (reuse-detection) |
| expires_at | timestamptz | |
| created_at | timestamptz | |
| revoked_at | timestamptz NULL | отзыв |
| replaced_by | uuid NULL | id токена-преемника при ротации |

Индексы: `(user_id)`, `(family_id)`.

### auth_tokens

Одноразовые токены верификации email, подтверждения смены email и сброса пароля.

| Поле | Тип | Описание |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → users CASCADE | |
| purpose | text CHECK IN ('email_verify','email_change','password_reset') | |
| token_hash | char(64) UNIQUE | |
| expires_at | timestamptz | TTL: 1 ч / 1 ч / 30 мин |
| used_at | timestamptz NULL | |

### canvases

| Поле | Тип | Описание |
|---|---|---|
| id | uuid PK | |
| owner_id | uuid FK → users CASCADE | владелец = автор |
| title | text NOT NULL CHECK (char_length ≤ 200) | |
| access_level | text NOT NULL CHECK IN ('private','public') DEFAULT 'private' | |
| public_slug | text UNIQUE NULL | slug публичной ссылки; NULL при `private` |
| created_at / updated_at | timestamptz | |

CHECK: `(access_level = 'public') = (public_slug IS NOT NULL)`. Индекс `(owner_id)`. При включении публичности генерируется новый slug, при выключении — обнуляется (старая ссылка перестаёт работать).

### notes

Заметка принадлежит ровно одному канвасу. Автор — создатель заметки (владелец канваса или editor канваса).

| Поле | Тип | Описание |
|---|---|---|
| id | uuid PK | |
| canvas_id | uuid FK → canvases CASCADE | |
| author_id | uuid FK → users | автор = владелец заметки |
| title | text NOT NULL CHECK (char_length ≤ 200) | |
| body_md | text NOT NULL DEFAULT '' | markdown-исходник с `[[...]]` |
| importance | smallint NOT NULL DEFAULT 3 CHECK BETWEEN 1 AND 5 | |
| is_relevant | boolean NOT NULL DEFAULT true | `false` = архив: заметка скрыта с канваса, но данные/ссылки сохранены |
| visibility | text NOT NULL DEFAULT 'public' CHECK IN ('public','private') | |
| x, y | double precision NOT NULL DEFAULT 0 | позиция ноды |
| width | int NOT NULL DEFAULT 220 CHECK BETWEEN 40 AND 400 | ширина ноды (0008, 0009, 0012) |
| height | int NULL CHECK (IS NULL OR BETWEEN 40 AND 400) | фиксированная высота; `NULL` — авто по содержимому (0007, диапазон 0008–0009, минимум 0012) |
| created_at / updated_at | timestamptz | |
| deleted_at | timestamptz NULL | legacy soft-delete; новые записи не создаются (0011) |

Индексы: `(canvas_id)`, `(canvas_id, updated_at DESC, id DESC) WHERE deleted_at IS NULL AND is_relevant = true` (активные), `(canvas_id, updated_at DESC, id DESC) WHERE is_relevant = false` (архив), `(author_id)`.

### tags (per-canvas)

| Поле | Тип |
|---|---|
| id | uuid PK |
| canvas_id | uuid FK → canvases CASCADE |
| name | citext NOT NULL CHECK (char_length ≤ 50) |
| color | text NOT NULL DEFAULT '#7c3aed' CHECK ~ '^#[0-9a-fA-F]{6}$' |

UNIQUE `(canvas_id, name)`. Rename/delete тега — UPDATE/DELETE одной строки, `note_tags` каскадирует.

### note_tags

| Поле | Тип |
|---|---|
| note_id | uuid FK → notes CASCADE |
| tag_id | uuid FK → tags CASCADE |

PK `(note_id, tag_id)`, индекс `(tag_id)`. Тег и заметка должны быть из одного канваса (проверяется сервисом).

### indirect_links

Кэшированный разбор `[[wikilinks]]` из `body_md`. Для заметки пересоздаётся целиком в транзакции при каждом сохранении тела. Единственный механизм связей на канвасе: прямые `direct_links` удалены миграцией `0010_drop_direct_links.sql`.

| Поле | Тип | Описание |
|---|---|---|
| id | uuid PK | |
| from_note_id | uuid FK → notes CASCADE | заметка-источник |
| to_note_id | uuid NULL FK → notes ON DELETE CASCADE | цель, если она существует (в том числе архивная) |
| raw_target | text NOT NULL | часть цели из `[[target\|label]]` (uuid или заголовок) |
| link_label | text NULL | подпись `label`, если указана |
| resolved | boolean NOT NULL | цель найдена в этом канвасе |
| deleted_target_id | uuid NULL | legacy-поле tombstone; не заполняется, старые строки удалены миграцией 0011 |

UNIQUE `(from_note_id, raw_target)` (повторяющаяся цель — одна строка). Индексы `(from_note_id)`, `(to_note_id)`.

Состояния строки:
- `resolved = true`, `to_note_id` задан — ссылка разрешена; цель может быть активной или архивной. Архивная цель остаётся разрешимой, чтобы ссылки пережили архив и восстановление.
- `resolved = false`, `to_note_id IS NULL` — цель не найдена (опечатка/переименование): ребра на графе нет, в тексте — обычный чип без связи.
- При окончательном удалении заметки её входящие строки `indirect_links` удаляются каскадом `to_note_id`; отдельной пометки «ссылка удалена» больше нет.

### deleted_notes (legacy tombstone)

Историческая таблица tombstone'ов. Новые строки не создаются: окончательное удаление заметки больше не оставляет tombstone. Таблица сохранена для совместимости и будет удалена отдельной миграцией.

| Поле | Тип |
|---|---|
| note_id | uuid PK |
| canvas_id | uuid FK → canvases ON DELETE CASCADE |
| title_snapshot | text |
| deleted_by | uuid FK → users ON DELETE SET NULL |
| deleted_at | timestamptz |

Нужен был, чтобы `POST /notes/{id}/restore` отвечал 410 (а не 404) на стёртую заметку и чтобы показывать заголовок в пометке «ссылка удалена». Эти сценарии удалены вместе с soft-delete/tombstone-семантикой; таблица остаётся только как историческая и удаляется вместе с канвасом.

### canvas_access

| Поле | Тип |
|---|---|
| canvas_id | uuid FK CASCADE |
| user_id | uuid FK → users CASCADE |
| role | text CHECK IN ('viewer','editor') |
| granted_by | uuid FK → users ON DELETE SET NULL |
| created_at | timestamptz |

PK `(canvas_id, user_id)`. Владелец в таблице **не** хранится; авторство заметки живёт в `notes.author_id` и таблицей доступа не является.

### invitations

Приглашения только для зарегистрированных адресов (email должен существовать в `users`, иначе `422` и строка не создаётся). Доступ выдаётся только после явного принятия приглашения. Инвайты бывают только на канвас (`0006_drop_note_access.sql`).

| Поле | Тип | Описание |
|---|---|---|
| id | uuid PK | |
| canvas_id | uuid NOT NULL FK → canvases CASCADE | единственная цель инвайта |
| email | citext NOT NULL | |
| role | text CHECK IN ('viewer','editor') | |
| status | text CHECK IN ('pending','accepted','revoked') DEFAULT 'pending' | |
| invited_by | uuid FK → users ON DELETE SET NULL | |
| created_at / resolved_at | timestamptz | |

CHECK: `canvas_id IS NOT NULL`. UNIQUE `(canvas_id, email)` среди `pending`. Пока инвайт `pending`, доступа нет. Принятие (`accepted`) создаёт строку `canvas_access`; отказ пользователя или отзыв владельцем — `revoked`. Подтверждение email само по себе доступ не выдаёт.

### attachments

| Поле | Тип | Описание |
|---|---|---|
| id | uuid PK | |
| uploader_id | uuid FK → users | |
| note_id | uuid NULL FK → notes ON DELETE SET NULL | `null` только для аватара; строки удаляются явно при окончательном удалении заметки/удалении канваса |
| kind | text CHECK IN ('image','audio','avatar') | |
| s3_key | text UNIQUE | заметки: `canvases/{canvasId}/notes/{noteId}/{uuid}.{ext}`; аватар: `avatars/{userId}/{uuid}.{ext}` |
| filename | text | оригинальное имя (только для отображения, в ключ не попадает) |
| mime | text | определяется по содержимому |
| size_bytes | bigint | лимиты: image 5 МБ, audio 25 МБ |
| width / height | int NULL | только для картинок |
| created_at | timestamptz | |

Строки удаляются каскадом вместе с заметкой/канвасом; объекты в S3 удаляет `StorageService` после коммита (ключи собираются до удаления). Если удаление в S3 упало — ошибка логируется, объект остаётся «сиротой» (фоновая чистка — вне v1). Текстовые файлы `.md/.txt` как вложения не хранятся: их содержимое превращается в `body_md` (импорт или вставка в редактор).

### schema_migrations

`version text PK, applied_at timestamptz`.

## Жизненный цикл заметки

```mermaid
stateDiagram-v2
    [*] --> Активна: создание на канвасе
    Активна --> Архив: «в архив» (is_relevant=false)
    Архив --> Активна: «восстановить» (is_relevant=true)
    Активна --> [*]: DELETE — hard delete, вложения и ссылки удаляются
    Архив --> [*]: purge — hard delete, вложения и ссылки удаляются
```

- «Активна»: нода на канвасе, заметка участвует в графе, поиске и публичных страницах.
- «Архив»: нода скрыта с канваса, заметка не попадает в граф, поиск, `noteCount` и публичные страницы; тело, теги, настройки, позиция, вложения и ссылки сохраняются. До восстановления заметку можно редактировать (из диалога архива, бейдж «В архиве»); `to_note_id` ссылок остаётся валидным, поэтому связи возвращаются вместе с заметкой.
- «Окончательное удаление»: `DELETE` для активной заметки или `purge` для архивной. Строка `notes`, вложения и все строки `indirect_links`, ссылающиеся на заметку, удаляются; восстановление невозможно.
- Удаление канваса: hard delete с каскадом всех заметок (включая архивные), ссылок, тегов, доступов и инвайтов (подтверждение в UI).

## ER-диаграмма

```mermaid
erDiagram
    users ||--o{ canvases : "владеет"
    users ||--o{ notes : "пишет"
    users ||--o{ refresh_tokens : "имеет"
    users ||--o{ auth_tokens : "имеет"
    users ||--o{ attachments : "загружает"
    users ||--o{ canvas_access : "viewer/editor"

    canvases ||--o{ notes : "содержит"
    canvases ||--o{ tags : "теги канваса"
    canvases ||--o{ canvas_access : "доступы"
    canvases ||--o{ invitations : "приглашения"

    notes ||--o{ note_tags : ""
    tags ||--o{ note_tags : ""
    notes ||--o{ indirect_links : "from/to"
    notes ||--o{ attachments : "вложения"
```
