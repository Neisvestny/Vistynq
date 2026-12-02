<?php

declare(strict_types=1);

require_once __DIR__ . '/IntegrationTestCase.php';

use Vistynq\Controllers\AccessController;
use Vistynq\Http\Response;

/**
 * Видимость заметки (docs/api.md §Доступ): public/private; меняют только
 * владелец канваса и автор заметки. Отдельных грантов на заметку больше
 * нет (миграция 0006_drop_note_access.sql).
 */
final class NoteVisibilityTest extends IntegrationTestCase
{
    private string $ownerId;
    private string $authorId;
    private string $editorId;
    private string $strangerId;
    private string $canvasId;
    private string $noteId;
    private AccessController $access;

    protected function setUp(): void
    {
        parent::setUp();

        $this->access = $this->service(AccessController::class);
        $this->ownerId = $this->createUser();
        $this->authorId = $this->createUser();
        $this->editorId = $this->createUser();
        $this->strangerId = $this->createUser();

        $this->canvasId = $this->createCanvas($this->ownerId, 'Заметки и видимость');
        $this->grantCanvasAccess($this->canvasId, $this->editorId, 'editor');
        // Автор — участник канваса: без членства лок-аут закрыл бы ему заметку.
        $this->grantCanvasAccess($this->canvasId, $this->authorId, 'editor');
        $this->noteId = $this->createNote($this->canvasId, $this->authorId, 'Заметка');
    }

    public function testAuthorAndCanvasOwnerCanChangeVisibility(): void
    {
        $this->assertSame(['visibility' => 'private'], $this->setVisibility('private', $this->authorId));
        $this->assertSame('private', $this->noteVisibility());

        $this->assertSame(['visibility' => 'public'], $this->setVisibility('public', $this->ownerId));
        $this->assertSame('public', $this->noteVisibility());
    }

    public function testVisibilityRequiresOwnerOrAuthor(): void
    {
        // Editor канваса видит публичную заметку, но видимостью не управляет.
        $this->assertApiStatus(403, fn (): array => $this->setVisibility('private', $this->editorId));
        $this->assertApiStatus(404, fn (): array => $this->setVisibility('private', $this->strangerId));
        $this->assertApiStatus(422, fn (): array => $this->setVisibility('hidden', $this->authorId));
    }

    public function testUnverifiedAuthorCannotChangeVisibility(): void
    {
        $unverified = $this->createUser(verified: false);
        $this->grantCanvasAccess($this->canvasId, $unverified, 'editor');
        $noteId = $this->createNote($this->canvasId, $unverified, 'Черновик');

        $e = $this->assertApiStatus(403, fn (): Response => $this->access->setVisibility($this->request(
            'PUT',
            "/api/v1/notes/{$noteId}/visibility",
            ['id' => $noteId],
            ['visibility' => 'private'],
            [],
            [],
            $unverified,
        )));
        $this->assertSame('EMAIL_NOT_VERIFIED', $e->errorCode());
    }

    public function testPrivateNoteIsHiddenFromCanvasEditor(): void
    {
        $this->setVisibility('private', $this->authorId);

        // Приватная заметка editor'у канваса не видна вовсе → 404, а не 403.
        $this->assertApiStatus(404, fn (): Response => $this->noteDetail($this->editorId));
        // Автор видит.
        $this->assertSame('private', $this->noteDetail($this->authorId)['visibility']);
    }

    /**
     * @return array<string, mixed>
     */
    private function setVisibility(string $visibility, string $userId): array
    {
        $response = $this->access->setVisibility($this->request(
            'PUT',
            "/api/v1/notes/{$this->noteId}/visibility",
            ['id' => $this->noteId],
            ['visibility' => $visibility],
            [],
            [],
            $userId,
        ));
        $this->assertSame(200, $response->status());

        return $this->json($response);
    }

    /**
     * @return array<string, mixed>
     */
    private function noteDetail(string $userId): array
    {
        $response = $this->noteController->show($this->request(
            'GET',
            "/api/v1/notes/{$this->noteId}",
            ['id' => $this->noteId],
            null,
            [],
            [],
            $userId,
        ));
        $this->assertSame(200, $response->status());

        return $this->json($response);
    }

    private function noteVisibility(): string
    {
        $stmt = $this->db->pdo()->prepare('SELECT visibility FROM notes WHERE id = :id');
        $stmt->execute(['id' => $this->noteId]);

        return (string) $stmt->fetchColumn();
    }
}
