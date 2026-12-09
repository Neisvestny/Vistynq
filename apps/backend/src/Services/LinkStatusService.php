<?php

declare(strict_types=1);

namespace Vistynq\Services;

use Vistynq\Repositories\NoteRepositoryInterface;
use Vistynq\Support\ApiException;
use Vistynq\Support\Validator;

final class LinkStatusService
{
    public const STATUS_ACTIVE = 'active';
    public const STATUS_ARCHIVED = 'archived';
    public const STATUS_UNAVAILABLE = 'unavailable';


    private const MAX_TARGETS = 100;


    private const MAX_TARGET_LENGTH = 200;

    public function __construct(
        private readonly NoteRepositoryInterface $notes,
        private readonly AccessService $access,
    ) {
    }

    /**
     * @param list<mixed> $targets
     * @return array<string, string> цель => статус; ключи — все нормализованные в�
     */
    public function resolve(string $canvasId, string $userId, array $targets): array
    {
        return $this->resolveWithIds($canvasId, $userId, $targets)['statuses'];
    }

    /**
     * @param list<mixed> $targets
     * @return array{statuses: array<string, string>, ids: array<string, string|null>}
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


        if ($normalized === []) {
            return ['statuses' => [], 'ids' => []];
        }


        $this->access->getCanvasContext($canvasId, $userId);

        /** @var array<string, string> $statuses */
        $statuses = array_fill_keys($normalized, self::STATUS_UNAVAILABLE);
        /** @var array<string, string|null> $resolvedIds */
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
