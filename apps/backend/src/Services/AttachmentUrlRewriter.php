<?php

declare(strict_types=1);

namespace Vistynq\Services;

/**
 * Заменяет устаревшие presigned-URL вложений в bodyMd на свежие.
 *
 * В body_md заметки хранится markdown с полной presigned-ссылкой (TTL S3_PRESIGN_TTL,
 * по умолчанию 1 ч). После истечения подписи MinIO отдаёт 403, и браузер показывает
 * alt-текст (имя файла) вместо картинки. Сравнение идёт по path — подписи в query
 * меняются, путь объекта остаётся тем же.
 */
final class AttachmentUrlRewriter
{
    /** Группы: 1 — "](" с опциональной "<", 2 — destination, 3 — ">" + title + ")" */
    private const DESTINATION_RE = '/(\]\(\s*<?)([^)\s>]+)(>?(?:\s+(?:"[^"]*"|\'[^\']*\'))?\s*\))/';

    /**
     * @param list<array<string, mixed>> $attachments payload-массивы вложений с ключом 'url'
     */
    public function rewrite(string $bodyMd, array $attachments): string
    {
        if ($bodyMd === '' || !str_contains($bodyMd, '](')) {
            return $bodyMd;
        }

        /** @var array<string, string> $freshByUrlPath */
        $freshByUrlPath = [];
        foreach ($attachments as $attachment) {
            $url = $attachment['url'] ?? null;
            if (!is_string($url) || $url === '') {
                continue;
            }
            $path = parse_url($url, PHP_URL_PATH);
            if (!is_string($path) || $path === '') {
                continue;
            }
            $freshByUrlPath[$path] = $url;
        }

        if ($freshByUrlPath === []) {
            return $bodyMd;
        }

        $rewritten = preg_replace_callback(
            self::DESTINATION_RE,
            static function (array $match) use ($freshByUrlPath): string {
                $destination = $match[2];
                $path = parse_url($destination, PHP_URL_PATH);
                if (!is_string($path)) {
                    return $match[0];
                }
                $fresh = $freshByUrlPath[$path] ?? null;
                if ($fresh === null || $fresh === $destination) {
                    return $match[0];
                }

                return $match[1] . $fresh . $match[3];
            },
            $bodyMd
        );

        return $rewritten ?? $bodyMd;
    }
}
