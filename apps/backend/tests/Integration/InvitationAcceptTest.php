<?php

declare(strict_types=1);

require_once __DIR__ . '/IntegrationTestCase.php';

use Vistynq\Controllers\AccessController;
use Vistynq\Controllers\AuthController;
use Vistynq\Controllers\InvitationController;
use Vistynq\Http\Response;

/**
 * Входящие приглашения (docs/api.md §Доступ, R16): список в дашборде,
 * явное принятие/отклонение. Подтверждение email больше не выдаёт доступ.
 */
final class InvitationAcceptTest extends IntegrationTestCase
{
    private string $ownerId;
    private string $canvasId;
    private string $noteId;
    private AccessController $access;
    private AuthController $auth;
    private InvitationController $invitations;

    protected function setUp(): void
    {
        parent::setUp();

        $this->access = $this->service(AccessController::class);
        $this->auth = $this->service(AuthController::class);
        $this->invitations = $this->service(InvitationController::class);

        $this->ownerId = $this->createUser();
        $this->canvasId = $this->createCanvas($this->ownerId, 'Инвайты');
        $this->noteId = $this->createNote($this->canvasId, $this->ownerId, 'Заметка с инвайтом');
    }

    public function testEmailVerificationDoesNotGrantAccess(): void
    {
        $userId = $this->createUser(verified: false);
        $email = $this->emailOf($userId);
        $invitationId = $this->inviteCanvas($email, 'editor');

        $resend = $this->auth->resendVerification($this->request(
            'POST',
            '/api/v1/auth/resend-verification',
            [],
            ['email' => $email],
        ));
        $this->assertSame(202, $resend->status());

        $token = $this->fetchVerifyTokenFromMailpit($email);
        $verify = $this->auth->verifyEmail($this->request(
            'POST',
            '/api/v1/auth/verify-email',
            [],
            ['token' => $token],
        ));
        $this->assertSame(200, $verify->status());

        $this->assertNull($this->canvasAccessRole($userId), 'доступ не выдаётся без accept');
        $this->assertSame('pending', $this->invitationStatus($invitationId));

        $items = $this->listInvitations($userId);
        $this->assertCount(1, $items);
        $this->assertSame($invitationId, $items[0]['id']);
    }

    public function testListAndAcceptCanvasInvitation(): void
    {
        $inviteeId = $this->createUser();
        $invitationId = $this->inviteCanvas($this->emailOf($inviteeId), 'editor');

        $items = $this->listInvitations($inviteeId);
        $this->assertCount(1, $items);
        $item = $items[0];
        $this->assertSame($invitationId, $item['id']);
        $this->assertSame('canvas', $item['resourceType']);
        $this->assertSame($this->canvasId, $item['canvasId']);
        $this->assertNull($item['noteId']);
        $this->assertSame('Инвайты', $item['title']);
        $this->assertSame('editor', $item['role']);
        $this->assertSame('R11/R12 Test', $item['invitedByName']);
        $this->assertIso8601($item['createdAt'], 'createdAt');

        $response = $this->acceptInvitation($inviteeId, $invitationId);
        $this->assertSame(200, $response->status());
        $this->assertSame([
            'resourceType' => 'canvas',
            'canvasId' => $this->canvasId,
            'noteId' => null,
        ], $this->json($response));

        $this->assertSame('editor', $this->canvasAccessRole($inviteeId));
        $this->assertSame('accepted', $this->invitationStatus($invitationId));
        $this->assertSame([], $this->listInvitations($inviteeId));

        // Повторный accept уже обработанного инвайта — 404.
        $this->assertApiStatus(404, fn (): Response => $this->acceptInvitation($inviteeId, $invitationId));
    }

    public function testListAndAcceptNoteInvitation(): void
    {
        $inviteeId = $this->createUser();
        $invitationId = $this->inviteNote($this->emailOf($inviteeId), 'viewer');

        $item = $this->listInvitations($inviteeId)[0];
        $this->assertSame('note', $item['resourceType']);
        $this->assertSame($this->canvasId, $item['canvasId']);
        $this->assertSame($this->noteId, $item['noteId']);
        $this->assertSame('Заметка с инвайтом', $item['title']);

        $response = $this->acceptInvitation($inviteeId, $invitationId);
        $this->assertSame(200, $response->status());
        $this->assertSame([
            'resourceType' => 'note',
            'canvasId' => $this->canvasId,
            'noteId' => $this->noteId,
        ], $this->json($response));

        $this->assertSame('viewer', $this->noteAccessRole($inviteeId));
        $this->assertSame('accepted', $this->invitationStatus($invitationId));
        $this->assertSame([], $this->listInvitations($inviteeId));
    }

    public function testDeclineInvitationRevokesItWithoutAccess(): void
    {
        $inviteeId = $this->createUser();
        $invitationId = $this->inviteCanvas($this->emailOf($inviteeId), 'viewer');

        $response = $this->declineInvitation($inviteeId, $invitationId);
        $this->assertSame(204, $response->status());
        $this->assertSame('revoked', $this->invitationStatus($invitationId));
        $this->assertNull($this->canvasAccessRole($inviteeId));
        $this->assertSame([], $this->listInvitations($inviteeId));

        // Повторный отказ уже обработанного инвайта — 404.
        $this->assertApiStatus(404, fn (): Response => $this->declineInvitation($inviteeId, $invitationId));
    }

    public function testForeignAndMissingInvitationsAreNotFound(): void
    {
        $inviteeId = $this->createUser();
        $strangerId = $this->createUser();
        $invitationId = $this->inviteCanvas($this->emailOf($inviteeId), 'viewer');

        // Чужой инвайт не виден и не обрабатывается.
        $this->assertSame([], $this->listInvitations($strangerId));
        $this->assertApiStatus(404, fn (): Response => $this->acceptInvitation($strangerId, $invitationId));
        $this->assertApiStatus(404, fn (): Response => $this->declineInvitation($strangerId, $invitationId));
        $this->assertSame('pending', $this->invitationStatus($invitationId));

        // Несуществующий id — тоже 404.
        $this->assertApiStatus(404, fn (): Response => $this->acceptInvitation($inviteeId, $this->uuid()));
    }

    public function testReinviteAfterDeclineCreatesNewPending(): void
    {
        $inviteeId = $this->createUser();
        $email = $this->emailOf($inviteeId);
        $firstId = $this->inviteCanvas($email, 'viewer');

        $this->assertSame(204, $this->declineInvitation($inviteeId, $firstId)->status());

        $secondId = $this->inviteCanvas($email, 'editor');
        $this->assertNotSame($firstId, $secondId);
        $this->assertSame('pending', $this->invitationStatus($secondId));

        $items = $this->listInvitations($inviteeId);
        $this->assertCount(1, $items);
        $this->assertSame($secondId, $items[0]['id']);
        $this->assertSame('editor', $items[0]['role']);
    }

    private function inviteCanvas(string $email, string $role): string
    {
        $response = $this->access->inviteCanvas($this->request(
            'POST',
            "/api/v1/canvases/{$this->canvasId}/access/invite",
            ['id' => $this->canvasId],
            ['email' => $email, 'role' => $role],
            [],
            [],
            $this->ownerId,
        ));
        $this->assertSame(201, $response->status());
        $this->assertSame(['status' => 'pending'], $this->json($response));

        return $this->pendingInvitationId('canvas_id', $this->canvasId, $email);
    }

    private function inviteNote(string $email, string $role): string
    {
        $response = $this->access->inviteNote($this->request(
            'POST',
            "/api/v1/notes/{$this->noteId}/access/invite",
            ['id' => $this->noteId],
            ['email' => $email, 'role' => $role],
            [],
            [],
            $this->ownerId,
        ));
        $this->assertSame(201, $response->status());
        $this->assertSame(['status' => 'pending'], $this->json($response));

        return $this->pendingInvitationId('note_id', $this->noteId, $email);
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function listInvitations(string $userId): array
    {
        $response = $this->invitations->index($this->request(
            'GET',
            '/api/v1/invitations',
            [],
            null,
            [],
            [],
            $userId,
        ));
        $this->assertSame(200, $response->status());

        return $this->json($response);
    }

    private function acceptInvitation(string $userId, string $invitationId): Response
    {
        return $this->invitations->accept($this->request(
            'POST',
            "/api/v1/invitations/{$invitationId}/accept",
            ['id' => $invitationId],
            null,
            [],
            [],
            $userId,
        ));
    }

    private function declineInvitation(string $userId, string $invitationId): Response
    {
        return $this->invitations->decline($this->request(
            'POST',
            "/api/v1/invitations/{$invitationId}/decline",
            ['id' => $invitationId],
            null,
            [],
            [],
            $userId,
        ));
    }

    private function emailOf(string $userId): string
    {
        return $this->users->findById($userId)->email;
    }

    private function pendingInvitationId(string $column, string $resourceId, string $email): string
    {
        $stmt = $this->db->pdo()->prepare(
            "SELECT id FROM invitations
              WHERE {$column} = :resource_id AND email = :email AND status = 'pending'"
        );
        $stmt->execute(['resource_id' => $resourceId, 'email' => $email]);
        $id = $stmt->fetchColumn();

        $this->assertIsString($id, 'pending-инвайт не создан для ' . $email);

        return $id;
    }

    private function invitationStatus(string $invitationId): string
    {
        $stmt = $this->db->pdo()->prepare('SELECT status FROM invitations WHERE id = :id');
        $stmt->execute(['id' => $invitationId]);

        return (string) $stmt->fetchColumn();
    }

    private function canvasAccessRole(string $userId): ?string
    {
        $stmt = $this->db->pdo()->prepare(
            'SELECT role FROM canvas_access WHERE canvas_id = :canvas_id AND user_id = :user_id'
        );
        $stmt->execute(['canvas_id' => $this->canvasId, 'user_id' => $userId]);
        $role = $stmt->fetchColumn();

        return is_string($role) ? $role : null;
    }

    private function noteAccessRole(string $userId): ?string
    {
        $stmt = $this->db->pdo()->prepare(
            'SELECT role FROM note_access WHERE note_id = :note_id AND user_id = :user_id'
        );
        $stmt->execute(['note_id' => $this->noteId, 'user_id' => $userId]);
        $role = $stmt->fetchColumn();

        return is_string($role) ? $role : null;
    }
}
