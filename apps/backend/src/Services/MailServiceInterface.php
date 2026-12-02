<?php

declare(strict_types=1);

namespace Vistynq\Services;

/**
 * Outbound mail contract (roadmap R16/R17): AuthService and InvitationService
 * depend on the interface, unit tests substitute a fake.
 */
interface MailServiceInterface
{
    public function sendVerificationEmail(string $to, string $token): void;

    public function sendEmailChangeEmail(string $to, string $token): void;

    public function sendPasswordResetEmail(string $to, string $token): void;

    /**
     * Приглашение к ресурсу: ссылка ведёт на дашборд, где приглашение
     * можно принять или отклонить.
     *
     * @param string $resourceType canvas|note
     * @param string $link         абсолютная ссылка на дашборд
     */
    public function sendAccessInviteEmail(
        string $to,
        string $resourceType,
        string $resourceTitle,
        string $role,
        string $link,
    ): void;
}
