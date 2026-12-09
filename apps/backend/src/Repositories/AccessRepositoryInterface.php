<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

interface AccessRepositoryInterface
{
    /**
     * @return list<array{
     *     user_id: string|null,
     *     email: string,
     *     role: string,
     *     invitation_id: string|null,
     *     pending: bool
     * }>
     */
    public function listCanvasEntries(string $canvasId): array;


    public function grantCanvas(string $canvasId, string $userId, string $role, ?string $grantedBy): void;

    /** @return bool false, */
    public function updateCanvasRole(string $canvasId, string $userId, string $role): bool;

    /** @return bool false, */
    public function revokeCanvas(string $canvasId, string $userId): bool;
}
