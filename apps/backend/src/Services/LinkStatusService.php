<?php

declare(strict_types=1);

namespace Vistynq\Services;

use Vistynq\Repositories\NoteRepositoryInterface;
use Vistynq\Support\ApiException;
use Vistynq\Support\Validator;

/**
 * Статусы целей [[wikilink]] для капсул редактора заметок
 * (POST /notes/link-status, docs/openapi.yaml):
 *  - active      — живая заметка, видимая вызывающему (капсула синяя);
 *  - archived    — заметка в архиве, но видима (капсула жёлтая);
 *  - unavailable — заметки нет, она удалена либо не читается из-за
 *                  приватности (капсула красная).
 *
 * Политика повторяет AccessService::buildNoteContext: сначала доступ к
 * канвасу (404 — не раскрываем существование), затем правило видимости
 * private-заметки (автор или владелец канваса). Без совпадения строки —
 * unavailable, чтобы не угадывать причину на клиенте.
 */
final class LinkStatusService
{
    public const STATUS_ACTIVE = 'active';
    public const STATUS_ARCHIVED = 'archived';
    public const STATUS_UNAVAILABLE = 'unavailable';

    /** Потолок одной партии целей — защита тела запроса. */
    private const MAX_TARGETS = 100;

    /** Длиннее заголовка заметки (title maxLength:200) не бывает. */
    private const MAX_TARGET_LENGTH = 200;

    public function __construct(
        private readonly NoteRepositoryInterface $notes,
        private readonly AccessService $access,
    ) {
    }

    /**
     * @param list<mixed> $targets сырые цели [[...]] (uuid или заголовок)
     *
     * @return array<string, string> цель => статус; ключи — все нормализованные входные цели
     */
    public function resolve(string $canvasId, string $userId, array $targets): array
    {
        return $this->resolveWithIds($canvasId, $userId, $targets)['statuses'];
    }

    /**
     * То же, что resolve(), плюс id найденных целей — для перехода по
     * ссылке на заметку, которой нет в графе канваса (архив).
     *
     * @param list<mixed> $targets сырые цели [[...]] (uuid или заголовок)
     *
     * @return array{statuses: array<string, string>, ids: array<string, string|null>}
     *         ids: цель => id заметки либо null (цель не найдена / не видна);
     *         ключи — все нормализованные входные цели
     */
    public function resolveWithIds(string $canvasId, string $userId, array $targets): array
    {
        Validator::assert(
            ['canvasId' => $canvasId, 'targets' => $targets],
            ['canvasId' => 'required|uuid', 'targets' => 'required|array'],
        );

        /** @var list<string> $normalized */
        $normalized = [];
        /** @var array<string, true> $seen */
        $seen = [];
        foreach (array_values($targets) as $index => $target) {
            if (!is_string($target)) {
                throw ApiException::validation(['targets' => [sprintf('элемент %d: должен быть строкой', $index)]]);
            }
            $target = trim($target);
            if ($target === '') {
                continue;
            }
            if (mb_strlen($target) > self::MAX_TARGET_LENGTH) {
                throw ApiException::validation([
                    'targets' => [sprintf('элемент %d: не длиннее %d симв.', $index, self::MAX_TARGET_LENGTH)],
                ]);
            }
            if (isset($seen[$target])) {
                continue;
            }
            $seen[$target] = true;
            $normalized[] = $target;
        }

        if (count($normalized) > self::MAX_TARGETS) {
            throw ApiException::validation(['targets' => [sprintf('не более %d целей за запрос', self::MAX_TARGETS)]]);
        }

        // Без целей — пустой ответ без проверки канваса (валидация уже пройдена).
        if ($normalized === []) {
            return ['statuses' => [], 'ids' => []];
        }

        // 404: канваса нет либо у вызывающего нет прав на чтение.
        $this->access->getCanvasContext($canvasId, $userId);

        /** @var array<string, string> $statuses */
        $statuses = array_fill_keys($normalized, self::STATUS_UNAVAILABLE);
        /** @var array<string, string|null> $resolvedIds цель => id найденной заметки */
        $resolvedIds = array_fill_keys($normalized, null);

        $ids = [];
        $titles = [];
        foreach ($normalized as $target) {
            if (preg_match(Validator::UUID_PATTERN, $target) === 1) {
                $ids[] = $target;
            } else {
                $titles[] = $target;
            }
        }

        /** @var array<string, array<string,mixed>> $byId */
        $byId = [];
        /** @var array<string, array<string,mixed>> $byTitle */
        $byTitle = [];
        foreach ($this->notes->findVisibleLinkTargets($canvasId, $userId, $ids, $titles) as $row) {
            $byId[mb_strtolower((string) $row['id'])] = $row;
            $key = mb_strtolower((string) $row['title']);
            if (!isset($byTitle[$key])) {
                $byTitle[$key] = $row;
            }
        }

        foreach ($normalized as $target) {
            $row = preg_match(Validator::UUID_PATTERN, $target) === 1
                ? ($byId[mb_strtolower($target)] ?? null)
                : ($byTitle[mb_strtolower($target)] ?? null);
            if ($row === null) {
                continue;
            }
            $resolvedIds[$target] = (string) $row['id'];
            $statuses[$target] = (bool) $row['is_relevant']
                ? self::STATUS_ACTIVE
                : self::STATUS_ARCHIVED;
        }

        return ['statuses' => $statuses, 'ids' => $resolvedIds];
    }
}
