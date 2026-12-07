<?php

declare(strict_types=1);

require_once __DIR__ . '/IntegrationTestCase.php';

use Vistynq\Http\Response;

/**
 * POST /notes/link-status (docs/openapi.yaml): статусы целей [[wikilink]]
 * для капсул редактора — active/archived/unavailable. Здесь проверяется
 * реальный SQL findVisibleLinkTargets (юнит-тест LinkStatusServiceTest
 * работает на фейке) и контракт контроллера.
 */
final class LinkStatusTest extends IntegrationTestCase
{
    private string $ownerId;
    private string $editorId;
    private string $strangerId;
    private string $canvasId;
    private string $activeId;
    private string $archivedId;
    private string $privateId;
    private string $deletedId;

    protected function setUp(): void
    {
        parent::setUp();

        $this->ownerId = $this->createUser();
        $this->editorId = $this->createUser();
        $this->strangerId = $this->createUser();

        $this->canvasId = $this->createCanvas($this->ownerId, 'Статусы ссылок');
        $this->grantCanvasAccess($this->canvasId, $this->editorId, 'editor');

        $this->activeId = $this->createNote($this->canvasId, $this->editorId, 'Активная заметка');
        $this->archivedId = $this->createNote($this->canvasId, $this->editorId, 'Архивная заметка');
        $this->privateId = $this->createNote($this->canvasId, $this->editorId, 'Приватная заметка');
        $this->deletedId = $this->createNote($this->canvasId, $this->editorId, 'Удалённая заметка');

        $this->setArchived($this->archivedId);
        $this->setVisibility($this->privateId, 'private');
        $this->deleteNote($this->deletedId);
    }

    public function testClassifiesUuidAndTitleTargets(): void
    {
        $statuses = $this->resolve($this->editorId, [
            $this->activeId,
            $this->archivedId,
            $this->deletedId,
            '55555555-5555-4555-8555-555555555555',
            mb_strtoupper($this->activeId),
            'Активная заметка',
            'Архивная заметка',
            'Нет такой заметки',
        ]);

        $this->assertSame([
            $this->activeId => 'active',
            $this->archivedId => 'archived',
            $this->deletedId => 'unavailable',
            '55555555-5555-4555-8555-555555555555' => 'unavailable',
            mb_strtoupper($this->activeId) => 'active',
            'Активная заметка' => 'active',
            'Архивная заметка' => 'archived',
            'Нет такой заметки' => 'unavailable',
        ], $statuses);
    }

    public function testPrivateNoteVisibility(): void
    {
        // Автор читает свою private-заметку…
        $this->assertSame(
            [$this->privateId => 'active'],
            $this->resolve($this->editorId, [$this->privateId]),
        );
        // …владелец канваса — тоже…
        $this->assertSame(
            [$this->privateId => 'active'],
            $this->resolve($this->ownerId, [$this->privateId]),
        );
        // …а участник канваса без авторства/владения — недоступна.
        $this->grantCanvasAccess($this->canvasId, $this->strangerId, 'viewer');
        $this->assertSame(
            [$this->privateId => 'unavailable'],
            $this->resolve($this->strangerId, [$this->privateId]),
        );
    }

    public function testUnknownCanvasIs404(): void
    {
        $this->assertApiStatus(404, fn (): Response => $this->linkStatus(
            $this->editorId,
            '99999999-9999-4999-8999-999999999999',
            [$this->activeId],
        ));
    }

    public function testStrangerOnPrivateCanvasIs404(): void
    {
        $this->assertApiStatus(404, fn (): Response => $this->linkStatus(
            $this->strangerId,
            $this->canvasId,
            [$this->activeId],
        ));
    }

    public function testValidationErrors(): void
    {
        $this->assertApiStatus(422, fn (): Response => $this->linkStatus(
            $this->editorId,
            'not-a-uuid',
            [$this->activeId],
        ));
        $this->assertApiStatus(422, fn (): Response => $this->linkStatus(
            $this->editorId,
            $this->canvasId,
            'не-массив',
        ));
        $this->assertApiStatus(422, fn (): Response => $this->linkStatus(
            $this->editorId,
            $this->canvasId,
            [42],
        ));

        $targets = [];
        for ($i = 0; $i < 101; $i++) {
            $targets[] = 'цель-' . $i;
        }
        $this->assertApiStatus(422, fn (): Response => $this->linkStatus(
            $this->editorId,
            $this->canvasId,
            $targets,
        ));
    }

    public function testStatusesIsJsonObjectEvenForNumericTitle(): void
    {
        $this->createNote($this->canvasId, $this->editorId, '123');
        $response = $this->linkStatus($this->editorId, $this->canvasId, ['123']);

        $body = $response->body();
        $this->assertStringContainsString('"statuses":{"123":"active"}', $body);
        $this->assertSame(['123' => 'active'], $this->json($response)['statuses']);
    }

    public function testIdsMapResolvesUuidAndTitleTargetsIncludingArchived(): void
    {
        $response = $this->linkStatus($this->editorId, $this->canvasId, [
            $this->activeId,
            $this->archivedId,
            $this->deletedId,
            'Архивная заметка',
            'Нет такой заметки',
        ]);

        $this->assertSame(200, $response->status());
        $this->assertSame([
            $this->activeId => $this->activeId,
            $this->archivedId => $this->archivedId,
            $this->deletedId => null,
            'Архивная заметка' => $this->archivedId,
            'Нет такой заметки' => null,
        ], $this->json($response)['ids']);
    }

    public function testIdsIsJsonObjectEvenForNumericTitle(): void
    {
        $noteId = $this->createNote($this->canvasId, $this->editorId, '123');
        $response = $this->linkStatus($this->editorId, $this->canvasId, ['123']);

        $this->assertStringContainsString('"ids":{"123":"' . $noteId . '"}', $response->body());
        $this->assertSame(['123' => $noteId], $this->json($response)['ids']);
    }

    /**
     * @param list<mixed> $targets
     *
     * @return array<string, string>
     */
    private function resolve(string $userId, array $targets): array
    {
        $response = $this->linkStatus($userId, $this->canvasId, $targets);
        $this->assertSame(200, $response->status());

        $statuses = $this->json($response)['statuses'];
        $this->assertIsArray($statuses);

        return $statuses;
    }

    /**
     * @param list<mixed>|mixed $targets
     */
    private function linkStatus(string $userId, string $canvasId, mixed $targets): Response
    {
        return $this->noteController->linkStatus($this->request(
            'POST',
            '/api/v1/notes/link-status',
            [],
            ['canvasId' => $canvasId, 'targets' => $targets],
            [],
            [],
            $userId,
        ));
    }

    private function setArchived(string $noteId): void
    {
        $this->db->pdo()
            ->prepare('UPDATE notes SET is_relevant = false WHERE id = :id')
            ->execute(['id' => $noteId]);
    }

    private function setVisibility(string $noteId, string $visibility): void
    {
        $this->db->pdo()
            ->prepare('UPDATE notes SET visibility = :visibility WHERE id = :id')
            ->execute(['visibility' => $visibility, 'id' => $noteId]);
    }

    private function deleteNote(string $noteId): void
    {
        $this->db->pdo()
            ->prepare('DELETE FROM notes WHERE id = :id')
            ->execute(['id' => $noteId]);
    }
}
