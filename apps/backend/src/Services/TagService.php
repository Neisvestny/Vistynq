<?php

declare(strict_types=1);

namespace Vistynq\Services;

use PDOException;
use Vistynq\Repositories\TagRepositoryInterface;
use Vistynq\Support\ApiException;
use Vistynq\Support\Validator;

final class TagService
{
    private const DEFAULT_COLOR = '#7c3aed';

    private const COLOR_PATTERN = '/^#[0-9a-fA-F]{6}$/';

    public function __construct(
        private readonly TagRepositoryInterface $tags,
        private readonly AccessService $access,
    ) {
    }

    /** @return list<array<string, mixed>> [{id, name, color}], */
    public function list(string $canvasId, ?string $userId): array
    {
        $this->access->getCanvasContext($canvasId, $userId);

        return array_map(
            static fn (array $row): array => self::toArray($row),
            $this->tags->findCanvasTags($canvasId),
        );
    }

    /**
     * @param array<string, mixed> $data
     * @return array<string, mixed> Tag (201)
     */
    public function create(string $canvasId, string $userId, array $data): array
    {
        $this->access->assertVerified($userId);
        $this->access->requireCanvasEdit($canvasId, $userId);

        Validator::assert($data, ['name' => 'required|string|maxLength:50']);
        $name = trim((string) $data['name']);
        if ($name === '') {
            throw ApiException::validation(['name' => ['обязательное поле']]);
        }

        $color = self::DEFAULT_COLOR;
        if (array_key_exists('color', $data)) {
            $color = self::readColor($data['color']);
        }

        try {
            $row = $this->tags->create($canvasId, $name, $color);
        } catch (PDOException $e) {
            self::rethrowAsConflictIfDuplicate($e);
        }

        return self::toArray($row);
    }

    /**
     * @param array<string, mixed> $data
     * @return array<string, mixed> Tag (200)
     */
    public function update(string $tagId, string $userId, array $data): array
    {
        $tag = $this->tags->findById($tagId);
        if ($tag === null) {
            throw ApiException::notFound();
        }

        $this->access->assertVerified($userId);
        $this->access->requireCanvasEdit((string) $tag['canvas_id'], $userId);

        $fields = [];
        if (array_key_exists('name', $data)) {
            Validator::assert($data, ['name' => 'required|string|maxLength:50']);
            $name = trim((string) $data['name']);
            if ($name === '') {
                throw ApiException::validation(['name' => ['обязательное поле']]);
            }
            $fields['name'] = $name;
        }
        if (array_key_exists('color', $data)) {
            $fields['color'] = self::readColor($data['color']);
        }

        if ($fields === []) {

            return self::toArray($tag);
        }

        try {
            $row = $this->tags->update($tagId, $fields);
        } catch (PDOException $e) {
            self::rethrowAsConflictIfDuplicate($e);
        }

        return self::toArray($row ?? $tag);
    }


    public function delete(string $tagId, string $userId): void
    {
        $tag = $this->tags->findById($tagId);
        if ($tag === null) {
            throw ApiException::notFound();
        }

        $this->access->assertVerified($userId);
        $this->access->requireCanvasEdit((string) $tag['canvas_id'], $userId);

        $this->tags->delete($tagId);
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function toArray(array $row): array
    {
        return [
            'id' => (string) $row['id'],
            'name' => (string) $row['name'],
            'color' => (string) $row['color'],
        ];
    }


    private static function readColor(mixed $value): string
    {
        if (!is_string($value) || preg_match(self::COLOR_PATTERN, $value) !== 1) {
            throw ApiException::validation(['color' => ['ожидается цвет в формате #rrggbb']]);
        }

        return $value;
    }


    private static function rethrowAsConflictIfDuplicate(PDOException $e): never
    {
        if ((string) $e->getCode() === '23505') {
            throw ApiException::conflict(
                'Тег с таким именем уже существует',
                ['name' => ['дубль имени тега в этом канвасе']],
            );
        }

        throw $e;
    }
}
