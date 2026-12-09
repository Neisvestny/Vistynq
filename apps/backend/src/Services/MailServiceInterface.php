<?php

declare(strict_types=1);

namespace Vistynq\Services;

interface MailServiceInterface
{
    public function sendVerificationEmail(string $to, string $token): void;

    public function sendEmailChangeEmail(string $to, string $token): void;

    public function sendPasswordResetEmail(string $to, string $token): void;

    /** @param string $link */
    public function sendAccessInviteEmail(
        string $to,
        string $resourceTitle,
        string $role,
        string $link,
    ): void;
}
