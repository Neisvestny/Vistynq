# Production image for the Vistynq backend.
# Build context: apps/backend

FROM composer:2 AS vendor

WORKDIR /app

COPY composer.json composer.lock ./

# The builder image does not need pdo_pgsql/sodium: the runtime stage is
# asserted separately, and --no-scripts means the lockfile is the only source
# of truth for the dependency set.
RUN composer install \
    --no-dev \
    --no-interaction \
    --no-progress \
    --prefer-dist \
    --optimize-autoloader \
    --no-scripts \
    --ignore-platform-reqs

COPY . .

RUN composer dump-autoload --no-dev --optimize --classmap-authoritative


FROM php:8.4-fpm-alpine AS runtime

RUN apk add --no-cache ca-certificates libpq libsodium \
    && apk add --no-cache --virtual .build-deps $PHPIZE_DEPS libpq-dev libsodium-dev \
    && docker-php-ext-install -j"$(nproc)" pdo_pgsql opcache \
    && if ! php -m | grep -qi '^sodium$'; then docker-php-ext-install -j"$(nproc)" sodium; fi \
    && apk del .build-deps

# Fail the build early if a required extension is missing from the base image.
RUN php -r 'foreach (["pdo_pgsql", "sodium", "curl", "fileinfo", "simplexml"] as $ext) { if (!extension_loaded($ext)) { fwrite(STDERR, "Missing PHP extension: " . $ext . PHP_EOL); exit(1); } }'

WORKDIR /app

COPY --from=vendor /app /app
COPY php-uploads.ini /usr/local/etc/php/conf.d/uploads.ini
COPY php-prod.ini /usr/local/etc/php/conf.d/zz-prod.ini
COPY php-fpm-pool.conf /usr/local/etc/php-fpm.d/zz-pool.conf
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
    && mkdir -p /app/storage \
    && chown -R www-data:www-data /app/storage

EXPOSE 9000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD php -r 'exit(extension_loaded("pdo_pgsql") && extension_loaded("sodium") ? 0 : 1);'

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["php-fpm", "-F"]
