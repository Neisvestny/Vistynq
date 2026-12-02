<?php

declare(strict_types=1);

namespace Vistynq\Services;

use Throwable;
use Vistynq\Config\Config;
use Vistynq\Repositories\AccessRepositoryInterface;
use Vistynq\Repositories\CanvasRepositoryInterface;
use Vistynq\Repositories\InvitationRepositoryInterface;
use Vistynq\Repositories\NoteRepositoryInterface;
use Vistynq\Repositories\UserRepositoryInterface;
use Vistynq\Support\ApiException;
use Vistynq\Support\Database;
use Vistynq\Support\Logger;

/**
 * Приглашения (docs/api.md §Доступ, docs/architecture.md §5).
 *
 * Приглашать можно только зарегистрированный адрес: он получает pending-инвайт
 * и видит его в дашборде. Для неизвестного адреса инвайт не создаётся (422).
 * Доступ выдаётся только после явного принятия приглашения.
 */
final class InvitationService
{
    private const ROLES = ['viewer', 'editor'];

    public function __construct(
        private readonly CanvasRepositoryInterface $canvases,
        private readonly NoteRepositoryInterface $notes,
        private readonly AccessRepositoryInterface $access,
        private readonly InvitationRepositoryInterface $invitations,
        private readonly UserRepositoryInterface $users,
        private readonly AccessService $accessService,
        private readonly MailServiceInterface $mail,
        private readonly Database $db,
        private readonly Config $config,
        private readonly Logger $logger,
    ) {
    }

    /**
     * @return string pending
     */
    public function inviteToCanvas(string $canvasId, string $inviterId, string $email, string $role): string
    {
        self::assertRole($role);
        $this->accessService->assertVerified($inviterId);
        $canvas = $this->accessService->requireCanvasManage($canvasId, $inviterId)['canvas'];
        $email = self::normalizeEmail($email);
        $this->assertNotSelf($inviterId, $email);

        $target = $this->requireAccount($email);
        if ($target->id === (string) $canvas['owner_id']) {
            throw ApiException::validation(['email' => ['владелец уже имеет полный доступ']]);
        }
        if ($this->canvases->findCanvasAccess($canvasId, $target->id) !== null) {
            throw ApiException::conflict('Доступ уже выдан', ['email' => ['доступ уже существует']]);
        }

        $this->invitations->upsertPendingForCanvas($canvasId, $email, $role, $inviterId);
        $this->notifyInvite($email, 'canvas', (string) $canvas['title'], $role);

        return 'pending';
    }

    /**
     * @return string pending
     */
    public function inviteToNote(string $noteId, string $inviterId, string $email, string $role): string
    {
        self::assertRole($role);
        $this->accessService->assertVerified($inviterId);
        $ctx = $this->accessService->requireNoteAccessManage($noteId, $inviterId);
        $note = $ctx['note'];
        $email = self::normalizeEmail($email);
        $this->assertNotSelf($inviterId, $email);

        $target = $this->requireAccount($email);
        if ($target->id === (string) $note['author_id'] || $target->id === (string) $ctx['canvas']['owner_id']) {
            throw ApiException::validation(['email' => ['автор и владелец канваса уже имеют доступ']]);
        }
        if ($this->notes->findNoteAccess($noteId, $target->id) !== null) {
            throw ApiException::conflict('Доступ уже выдан', ['email' => ['доступ уже существует']]);
        }

        $this->invitations->upsertPendingForNote($noteId, $email, $role, $inviterId);
        $this->notifyInvite($email, 'note', (string) $note['title'], $role);

        return 'pending';
    }

    /**
     * Pending-приглашения текущего пользователя для дашборда.
     *
     * @return list<array<string,mixed>>
     */
    public function listForUser(string $userId): array
    {
        $user = $this->users->findById($userId);
        if ($user === null) {
            throw ApiException::unauthorized();
        }

        return array_map(
            static fn (array $row): array => [
                'id' => (string) $row['id'],
                'resourceType' => (string) $row['resource_type'],
                'canvasId' => (string) $row['canvas_id'],
                'noteId' => $row['note_id'] !== null ? (string) $row['note_id'] : null,
                'title' => (string) $row['title'],
                'role' => (string) $row['role'],
                'invitedByName' => $row['invited_by_name'] !== null ? (string) $row['invited_by_name'] : null,
                'createdAt' => self::date((string) $row['created_at']),
            ],
            $this->invitations->findPendingForEmailWithDetails($user->email),
        );
    }

    /**
     * Принять приглашение: выдать доступ и пометить инвайт accepted.
     *
     * @return array{resourceType: string, canvasId: string, noteId: ?string}
     */
    public function acceptForUser(string $invitationId, string $userId): array
    {
        $user = $this->users->findById($userId);
        if ($user === null) {
            throw ApiException::unauthorized();
        }

        return $this->db->transaction(function () use ($invitationId, $userId, $user): array {
            $row = $this->invitations->findPendingByIdForUpdate($invitationId, $user->email);
            if ($row === null) {
                throw ApiException::notFound('Приглашение не найдено');
            }

            $grantedBy = $row['invited_by'] !== null ? (string) $row['invited_by'] : null;

            if ($row['canvas_id'] !== null) {
                $canvasId = (string) $row['canvas_id'];
                $this->access->grantCanvas($canvasId, $userId, (string) $row['role'], $grantedBy);
                $result = [
                    'resourceType' => 'canvas',
                    'canvasId' => $canvasId,
                    'noteId' => null,
                ];
            } elseif ($row['note_id'] !== null) {
                $noteId = (string) $row['note_id'];
                $this->access->grantNote($noteId, $userId, (string) $row['role'], $grantedBy);
                $result = [
                    'resourceType' => 'note',
                    'canvasId' => (string) $row['resource_canvas_id'],
                    'noteId' => $noteId,
                ];
            } else {
                throw ApiException::notFound('Приглашение не найдено');
            }

            $this->invitations->accept($invitationId);

            return $result;
        });
    }

    /**
     * Отклонить приглашение (status=revoked, resolved_at=now).
     */
    public function declineForUser(string $invitationId, string $userId): void
    {
        $user = $this->users->findById($userId);
        if ($user === null) {
            throw ApiException::unauthorized();
        }

        $this->db->transaction(function () use ($invitationId, $user): void {
            $row = $this->invitations->findPendingByIdForUpdate($invitationId, $user->email);
            if ($row === null || !$this->invitations->revoke($invitationId)) {
                throw ApiException::notFound('Приглашение не найдено');
            }
        });
    }

    private function requireAccount(string $email): \Vistynq\Models\User
    {
        $target = $this->users->findByEmail($email);
        if ($target === null) {
            throw ApiException::validation(['email' => ['пользователь с таким email не найден']]);
        }

        return $target;
    }

    private function assertNotSelf(string $inviterId, string $email): void
    {
        $inviter = $this->users->findById($inviterId);
        if ($inviter !== null && strcasecmp($inviter->email, $email) === 0) {
            throw ApiException::validation(['email' => ['нельзя пригласить самого себя']]);
        }
    }

    private function notifyInvite(
        string $email,
        string $resourceType,
        string $title,
        string $role,
    ): void {
        $link = $this->config->frontendUrl() . '/dashboard';

        try {
            $this->mail->sendAccessInviteEmail($email, $resourceType, $title, $role, $link);
        } catch (Throwable $e) {
            // Письмо — best-effort: инвайт уже в БД.
            $this->logger->error('access invite mail failed', [
                'exception' => $e::class,
                'error' => $e->getMessage(),
                'resourceType' => $resourceType,
            ]);
        }
    }

    private static function normalizeEmail(string $email): string
    {
        return trim($email);
    }

    private static function date(string $value): string
    {
        return (new \DateTimeImmutable($value))->format(DATE_ATOM);
    }

    private static function assertRole(string $role): void
    {
        if (!in_array($role, self::ROLES, true)) {
            throw ApiException::validation(['role' => ['допустимо viewer или editor']]);
        }
    }
}
