#!/bin/sh
set -e

mkdir -p /app/storage
chown -R www-data:www-data /app/storage

exec "$@"
