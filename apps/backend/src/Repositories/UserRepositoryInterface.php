<?php

declare(strict_types=1);

namespace Vistynq\Repositories;

use Vistynq\Models\User;

interface UserRepositoryInterface
{
    public function findById(string $id): ?User;

    public function findByEmail(string $email): ?User;

    public function insert(string $email, string $passwordHash, string $displayName): User;

    public function markEmailVerified(string $id): void;

    public function updatePassword(string $userId, string $passwordHash): void;

    public function updateDisplayName(string $userId, string $displayName): void;

    public function setPendingEmail(string $userId, string $email): void;


    public function setAvatarAttachmentId(string $userId, ?string $attachmentId): void;


    public function applyPendingEmail(string $userId): void;


    public function emailTaken(string $email, string $exceptUserId): bool;
}
