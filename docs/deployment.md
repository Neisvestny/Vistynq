# Продакшн-развёртывание

Прод-стек собирается и запускается на сервере из этого же репозитория: готовые
образы никуда не публикуются. Все реальные домены, пароли и адреса SMTP
хранятся **только** в локальном `.env.production` на сервере (файл игнорируется
git) и в панели Cloudflare. В репозитории остаются только плейсхолдеры.

## Состав стека

`docker-compose.prod.yml` поднимает:

- `postgres` — PostgreSQL с persistent volume;
- `minio` — S3-совместимое хранилище с persistent volume;
- `minio-init` — one-shot создание приватного bucket;
- `migrate` — one-shot миграции через backend-образ (`php bin/migrate`);
- `backend` — PHP-FPM, собранный multi-stage Dockerfile (Composer + runtime);
- `edge` — nginx: SPA, `/api/`, `/healthz`, прокси медиа на MinIO.

Наружу опубликованы только loopback-порты edge:

- `127.0.0.1:8080` — приложение (SPA + API + healthcheck);
- `127.0.0.1:8081` — медиа (presigned URL MinIO).

Cloudflare Tunnel подключается к этим портам. Входящие 80/443 на сервере не
нужны.

## Требования к серверу

- Linux x86_64, Docker Engine 24+ с Compose v2;
- 8 ГБ RAM и больше (лимиты Postgres и PHP-FPM рассчитаны на такой хост);
- исходящий HTTPS к Cloudflare для коннектора `cloudflared`;
- исходящий HTTPS к Docker Hub, Packagist и npm registry для сборки образов;
- `git`, `curl`, `openssl` для первичной настройки.

## Локальный `.env.production`

Создайте файл в корне проекта на сервере и сразу ограничьте права:

```bash
install -m 600 /dev/null .env.production
# затем откройте файл редактором и заполните значения
```

Шаблон (значения в `<...>` заменить на серверные):

```dotenv
POSTGRES_DB=vistynq
POSTGRES_USER=vistynq
POSTGRES_PASSWORD=<hex-секрет>
MINIO_ROOT_USER=<hex-секрет>
MINIO_ROOT_PASSWORD=<hex-секрет>

S3_BUCKET=vistynq-media
S3_REGION=us-east-1
S3_PUBLIC_ENDPOINT=https://<MEDIA_DOMAIN>

JWT_SECRET=<hex-секрет>
ACCESS_TTL=900
REFRESH_TTL=2592000

APP_URL=https://<APP_DOMAIN>
FRONTEND_URL=https://<APP_DOMAIN>
CORS_ORIGINS=

SMTP_HOST=<SMTP_HOST>
SMTP_PORT=587
SMTP_USER=<SMTP_USER>
SMTP_PASS=<SMTP_PASS>
SMTP_ENCRYPTION=starttls
SMTP_TIMEOUT=15
MAIL_FROM=<MAIL_FROM>

COOKIE_DOMAIN=
COOKIE_SECURE=true
TRUSTED_PROXIES=
LOG_LEVEL=info
```

Секреты удобно генерировать командами:

```bash
openssl rand -hex 10   # MINIO_ROOT_USER: 20 символов (ограничение MinIO)
openssl rand -hex 24   # POSTGRES_PASSWORD, MINIO_ROOT_PASSWORD
openssl rand -hex 32   # JWT_SECRET
```

Если пароль SMTP содержит `$`, `#`, пробелы или кавычки, заключите значение в
одинарные кавычки: Compose не подставляет переменные внутри `'...'`.

`COOKIE_DOMAIN` оставьте пустым: refresh-кука должна быть host-only для
`APP_DOMAIN`. `TRUSTED_PROXIES` тоже пустой: nginx сам подставляет реальный IP
клиента в `REMOTE_ADDR`, поэтому backend не доверяет произвольному
`X-Forwarded-For`.

## Cloudflare Tunnel

Туннель управляется remotely в Cloudflare Dashboard; локальный
`/etc/cloudflared/config.yml` не нужен. Установите коннектор на сервер по
токену из панели и запустите его как сервис.

В туннеле создайте два Public Hostname:

| Public hostname | Path | Service |
|---|---|---|
| `<APP_DOMAIN>` | пусто | `http://127.0.0.1:8080` |
| `<MEDIA_DOMAIN>` | пусто | `http://127.0.0.1:8084` |

Важно:

- **HTTP Host Header оставьте пустым.** Media-host должен получить исходный
  публичный `Host`: подпись S3 SigV4 включает hostname, иначе MinIO ответит
  `403 SignatureDoesNotMatch`.
- SSL/TLS mode зоны можно оставить `Automatic SSL/TLS` (рекомендуется) или
  `Full (strict)`. Режим зоны не меняет протокол до локального origin; не
  переключайте его на `Flexible` ради «исправления» ошибок туннеля.
- Включите `Always Use HTTPS` для зоны: refresh-кука выставляется с `Secure`,
  поэтому по HTTP логин работать не будет.
- Для `<MEDIA_DOMAIN>` добавьте Cache Rule с `Bypass cache`: presigned URL
  короткоживущие, а media-edge отдаёт `Cache-Control: private, no-store`.
- Если `cloudflared` запущен не на хосте, а в контейнере, `127.0.0.1` внутри
  контейнера — это не хост. В таком случае используйте `network_mode: host`
  или адрес хоста, доступный коннектору. Предпочтительный вариант — сервис на
  хосте.

## Первый деплой

```bash
cd <PROJECT_DIR>
git pull --ff-only
docker compose --env-file .env.production -f docker-compose.prod.yml build
docker compose --env-file .env.production -f docker-compose.prod.yml up -d
```

Порядок запуска: Postgres и MinIO → `minio-init` и `migrate` → backend →
edge. Миграции идемпотентны, повторный запуск безопасен. Если нужно прогнать
миграции отдельно:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm migrate
```

Проверить состояние:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml ps
docker compose --env-file .env.production -f docker-compose.prod.yml logs -f --tail=100
```

## Проверка

```bash
curl -fsS http://127.0.0.1:8080/healthz
curl -fsS https://<APP_DOMAIN>/api/v1/healthz
curl -fsSI https://<APP_DOMAIN>/
```

Ожидаемо:

- `/healthz` и `/api/v1/healthz` отвечают `200` и проверяют БД;
- SPA открывается по `https://<APP_DOMAIN>`;
- после загрузки аватара/вложения ссылка ведёт на `<MEDIA_DOMAIN>` и файл
  открывается;
- refresh-кука выставляется с `Secure` и `HttpOnly`;
- в логах `edge`/`backend` нет `502`, `504` и ошибок миграций.

Если media-ссылка отдаёт `403 SignatureDoesNotMatch`:

1. `S3_PUBLIC_ENDPOINT` должен точно совпадать с публичным media-hostname;
2. в Public Hostname не должен быть задан переопределяющий HTTP Host Header;
3. media origin должен быть `http://127.0.0.1:8081`.

## Обновления

```bash
cd <PROJECT_DIR>
git pull --ff-only
docker compose --env-file .env.production -f docker-compose.prod.yml build
docker compose --env-file .env.production -f docker-compose.prod.yml up -d
```

Compose пересоздаст изменившиеся контейнеры; `migrate` применит новые
миграции. Откат — вернуться на предыдущий git-коммит и повторить `build` +
`up -d` (с учётом совместимости миграций).

## Данные и резервные копии

Persistent volumes:

- `vistynq-prod_pgdata` — PostgreSQL;
- `vistynq-prod_minio-data` — объекты MinIO.

Автоматических бэкапов нет. `docker compose down -v` **уничтожает оба
volume вместе с данными**. Если данные нужны — делайте резервную копию
вручную до удаления стека.

## Эксплуатационные заметки

- `S3_ENDPOINT` всегда внутренний (`http://minio:9000`), а
  `S3_PUBLIC_ENDPOINT` — публичный media-host. `S3_USE_PATH_STYLE=true`
  обязателен для MinIO.
- SMTP работает через `587` + `STARTTLS` (`SMTP_ENCRYPTION=starttls`);
  провайдер должен разрешать отправку с `MAIL_FROM`.
- Образ `pgsty/silo:latest` оставлен для совместимости с dev/CI. Перед
  долгоживущим продом закрепите конкретный тег или digest.
- Образы backend/frontend собираются на сервере при каждом деплое; registry
  не используется.
- Не добавляйте реальные домены и секреты в README, docs или `.env.example`.
