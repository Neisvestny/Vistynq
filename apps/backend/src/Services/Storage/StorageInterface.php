<?php

declare(strict_types=1);

namespace Vistynq\Services\Storage;

interface StorageInterface
{
    public function putFile(string $key, string $sourcePath, string $contentType): void;

    public function delete(string $key): void;

    /** @param list<string> $keys */
    public function deleteMany(array $keys): void;


    public function url(string $key): string;


    public function ttl(): int;

    public function exists(string $key): bool;
}
