<?php

declare(strict_types=1);

require_once __DIR__ . '/IntegrationTestCase.php';

use Vistynq\Http\Request;
use Vistynq\Http\Response;
use Vistynq\Middleware\AuthMiddleware;
use Vistynq\Services\NoteService;

/**
 * Архив канваса и поиск (docs/ROADMAP.md R13, docs/api.md §Канвасы).
 * Архив: единый список живых is_relevant=false (без ?section=), стёртые
 * навсегда в него не попадают. Поиск: регистронезависимый, по заголовкам
 * и тегам, без архивных, с литеральным вводом %/_; ответ — SearchHit
 * {id, title, importance, matchedTag} (docs/openapi.yaml).
 */
final class ArchiveSearchTest extends IntegrationTestCase
{
    private string $ownerId;
    private string $viewerId;
    private string $editorId;
    private string $strangerId;
    private string $canvasId;
    private string $archivedId;
    private string $secondArchivedId;

    protected function setUp(): void
    {
        parent::setUp();

        $this->ownerId = $this->createUser();
        $this->viewerId = $this->createUser();
        $this->editorId = $this->createUser();
        $this->strangerId = $this->createUser();

        $this->canvasId = $this->createCanvas($this->ownerId, 'Архив и поиск');
        $this->grantCanvasAccess($this->canvasId, $this->viewerId, 'viewer');
        $this->grantCanvasAccess($this->canvasId, $this->editorId, 'editor');

        $pdo = $this->db->pdo();

        $this->archivedId = $this->createNote($this->canvasId, $this->ownerId, 'Рутина');
        $pdo->prepare('UPDATE notes SET is_relevant = false WHERE id = :id')
            ->execute(['id' => $this->archivedId]);

        $this->createNote($this->canvasId, $this->ownerId, 'Антикризисный план');
        $tagged = $this->createNote($this->canvasId, $this->ownerId, 'Проект X');
        $tagId = $this->createTag($this->canvasId, 'машинное обучение');
        $pdo->prepare('INSERT INTO note_tags (note_id, tag_id) VALUES (:n, :t)')
            ->execute(['n' => $tagged, 't' => $tagId]);

        $this->createNote($this->canvasId, $this->ownerId, '100% рост');
        $this->createNote($this->canvasId, $this->ownerId, 'A_B');
        $this->createNote($this->canvasId, $this->ownerId, 'AXB');

        $this->secondArchivedId = $this->createNote($this->canvasId, $this->ownerId, 'Удаляемая');
        $pdo->prepare('UPDATE notes SET is_relevant = false WHERE id = :id')
            ->execute(['id' => $this->secondArchivedId]);
    }

    public function testArchiveListsOnlyArchivedNotes(): void
    {
        $archive = $this->archiveAs($this->ownerId);

        $ids = array_column($archive['items'], 'id');
        sort($ids);
        $expected = [$this->archivedId, $this->secondArchivedId];
        sort($expected);
        $this->assertSame($expected, $ids, 'в архиве — только is_relevant=false');

        $byId = array_column($archive['items'], null, 'id');
        $item = $byId[$this->archivedId];
        $this->assertSame('Рутина', $item['title']);
        $this->assertNull($item['deletedAt'], 'архивная заметка не является soft-deleted');
        $this->assertFalse($item['isRelevant']);
        $this->assertIso8601($item['updatedAt'], 'archived.updatedAt');
        $this->assertArrayHasKey('importance', $item);
        $this->assertArrayHasKey('tagIds', $item);
    }

    public function testArchiveExcludesPermanentlyDeletedNotes(): void
    {
        $goneId = $this->createNote($this->canvasId, $this->ownerId, 'Стираемая');
        $service = $this->service(NoteService::class);
        $service->archive($goneId, $this->ownerId);
        $service->deleteArchived($goneId, $this->ownerId);

        $ids = array_column($this->archiveAs($this->ownerId)['items'], 'id');
        $this->assertNotContains($goneId, $ids, 'стёртая навсегда заметка не попадает в архив');
        $this->assertSame([], $this->rows('SELECT note_id FROM deleted_notes WHERE note_id = :id', ['id' => $goneId]));
    }

    public function testArchiveDoesNotRequireSectionQuery(): void
    {
        // Раньше ?section= был обязателен; теперь архив — один список,
        // и произвольные значения не влияют на выдачу.
        $this->assertSame(200, $this->noteController->archive($this->request(
            'GET',
            "/api/v1/canvases/{$this->canvasId}/archive",
            ['id' => $this->canvasId],
            null,
            ['section' => 'everything'],
            [],
            $this->ownerId,
        ))->status());
    }

    public function testArchiveExcludesLiveRelevantNotes(): void
    {
        $ids = array_column($this->archiveAs($this->ownerId)['items'], 'id');

        $liveRelevant = $this->rows(
            'SELECT id FROM notes WHERE canvas_id = :c AND deleted_at IS NULL AND is_relevant = true',
            ['c' => $this->canvasId],
        );
        foreach ($liveRelevant as $row) {
            $this->assertNotContains($row['id'], $ids, 'актуальная заметка не должна попадать в архив');
        }
    }

    public function testArchivePaginates(): void
    {
        $pdo = $this->db->pdo();
        foreach (['Ещё архивная 1', 'Ещё архивная 2'] as $title) {
            $id = $this->createNote($this->canvasId, $this->ownerId, $title);
            $pdo->prepare('UPDATE notes SET is_relevant = false WHERE id = :id')->execute(['id' => $id]);
        }

        $first = $this->archiveAs($this->ownerId, ['page' => '1', 'perPage' => '2']);
        $this->assertSame(1, $first['page']);
        $this->assertSame(2, $first['perPage']);
        $this->assertSame(4, $first['total']);
        $this->assertCount(2, $first['items']);

        $second = $this->archiveAs($this->ownerId, ['page' => '2', 'perPage' => '2']);
        $this->assertSame(4, $second['total']);
        $this->assertCount(2, $second['items']);
        $this->assertSame(
            [],
            array_intersect(
                array_column($first['items'], 'id'),
                array_column($second['items'], 'id'),
            ),
            'страницы архива не пересекаются',
        );
    }

    public function testArchiveRejectsInvalidPagination(): void
    {
        $e = $this->assertApiStatus(422, fn (): Response => $this->noteController->archive($this->request(
            'GET',
            "/api/v1/canvases/{$this->canvasId}/archive",
            ['id' => $this->canvasId],
            null,
            ['perPage' => '0'],
            [],
            $this->ownerId,
        )), 'perPage=0');

        $this->assertSame('VALIDATION_FAILED', $e->errorCode());
    }

    public function testArchiveRequiresEditor(): void
    {
        $this->assertApiStatus(403, fn (): Response => $this->noteController->archive($this->request(
            'GET',
            "/api/v1/canvases/{$this->canvasId}/archive",
            ['id' => $this->canvasId],
            null,
            [],
            [],
            $this->viewerId,
        )));
        $this->assertApiStatus(404, fn (): Response => $this->noteController->archive($this->request(
            'GET',
            "/api/v1/canvases/{$this->canvasId}/archive",
            ['id' => $this->canvasId],
            null,
            [],
            [],
            $this->strangerId,
        )));
    }

    public function testArchiveSearchByTitle(): void
    {
        // Create additional archived notes with different titles
        $pdo = $this->db->pdo();
        $id1 = $this->createNote($this->canvasId, $this->ownerId, 'Alpha Task');
        $pdo->prepare('UPDATE notes SET is_relevant = false WHERE id = :id')->execute(['id' => $id1]);
        $id2 = $this->createNote($this->canvasId, $this->ownerId, 'Beta Task');
        $pdo->prepare('UPDATE notes SET is_relevant = false WHERE id = :id')->execute(['id' => $id2]);
        $id3 = $this->createNote($this->canvasId, $this->ownerId, 'Gamma Report');
        $pdo->prepare('UPDATE notes SET is_relevant = false WHERE id = :id')->execute(['id' => $id3]);

        // Search by partial title (case-insensitive)
        $found = $this->archiveAs($this->ownerId, ['q' => 'task']);
        $ids = array_column($found['items'], 'id');
        $this->assertCount(2, $ids);
        $this->assertContains($id1, $ids);
        $this->assertContains($id2, $ids);
        $this->assertNotContains($id3, $ids);

        // Search with different case
        $found = $this->archiveAs($this->ownerId, ['q' => 'TASK']);
        $this->assertCount(2, $found['items']);

        // Search with no matches
        $found = $this->archiveAs($this->ownerId, ['q' => 'xyzzy']);
        $this->assertCount(0, $found['items']);

        // Empty query returns all archived notes
        $all = $this->archiveAs($this->ownerId);
        $found = $this->archiveAs($this->ownerId, ['q' => '']);
        $this->assertSame($all['total'], $found['total']);
        $this->assertSame(count($all['items']), count($found['items']));

        // Whitespace-only query treated as empty
        $found = $this->archiveAs($this->ownerId, ['q' => '   ']);
        $this->assertSame($all['total'], $found['total']);
    }

    public function testArchiveSearchPagination(): void
    {
        // Create many archived notes
        $pdo = $this->db->pdo();
        foreach (['Searchable 1', 'Searchable 2', 'Searchable 3', 'Other 1'] as $title) {
            $id = $this->createNote($this->canvasId, $this->ownerId, $title);
            $pdo->prepare('UPDATE notes SET is_relevant = false WHERE id = :id')->execute(['id' => $id]);
        }

        // Page 1 with search
        $first = $this->archiveAs($this->ownerId, ['page' => '1', 'perPage' => '2', 'q' => 'Searchable']);
        $this->assertSame(1, $first['page']);
        $this->assertSame(2, $first['perPage']);
        $this->assertSame(3, $first['total']);
        $this->assertCount(2, $first['items']);

        // Page 2 with search
        $second = $this->archiveAs($this->ownerId, ['page' => '2', 'perPage' => '2', 'q' => 'Searchable']);
        $this->assertSame(3, $second['total']);
        $this->assertCount(1, $second['items']);
        $this->assertSame(
            [],
            array_intersect(
                array_column($first['items'], 'id'),
                array_column($second['items'], 'id'),
            ),
            'страницы архива с поиском не пересекаются',
        );
    }

    public function testArchiveSearchTreatsWildcardsLiterally(): void
    {
        // Create archived note with wildcard in title
        $pdo = $this->db->pdo();
        $id = $this->createNote($this->canvasId, $this->ownerId, '100% done');
        $pdo->prepare('UPDATE notes SET is_relevant = false WHERE id = :id')->execute(['id' => $id]);

        // Search with literal %
        $found = $this->archiveAs($this->ownerId, ['q' => '100%']);
        $this->assertCount(1, $found['items']);
        $this->assertSame('100% done', $found['items'][0]['title']);
    }

    public function testArchiveSearchWithAccessControl(): void
    {
        // Editor can search archive
        $found = $this->archiveAs($this->editorId, ['q' => 'рутина']);
        $this->assertCount(1, $found['items']);
        $this->assertSame('Рутина', $found['items'][0]['title']);

        // Viewer cannot access archive
        $this->assertApiStatus(403, fn (): Response => $this->noteController->archive($this->request(
            'GET',
            "/api/v1/canvases/{$this->canvasId}/archive",
            ['id' => $this->canvasId],
            null,
            ['q' => 'рутина'],
            [],
            $this->viewerId,
        )));

        // Stranger cannot access archive
        $this->assertApiStatus(404, fn (): Response => $this->noteController->archive($this->request(
            'GET',
            "/api/v1/canvases/{$this->canvasId}/archive",
            ['id' => $this->canvasId],
            null,
            ['q' => 'рутина'],
            [],
            $this->strangerId,
        )));
    }

    public function testSearchMatchesTitleCaseInsensitively(): void
    {
        $found = $this->searchAs('антикризис', $this->ownerId);
        $this->assertCount(1, $found);
        $this->assertSame('Антикризисный план', $found[0]['title']);
        $this->assertNull($found[0]['matchedTag'], 'совпал заголовок → matchedTag = null');

        $upper = $this->searchAs('АНТИКРИЗИС', $this->ownerId);
        $this->assertCount(1, $upper, 'регистр не важен');
    }

    public function testSearchMatchesTagName(): void
    {
        $found = $this->searchAs('машинное', $this->ownerId);

        $this->assertCount(1, $found);
        $this->assertSame('Проект X', $found[0]['title']);
        $this->assertSame('машинное обучение', $found[0]['matchedTag'], 'совпал тег → его имя');
    }

    public function testSearchPaginates(): void
    {
        foreach (['Пагинация 1', 'Пагинация 2', 'Пагинация 3'] as $title) {
            $this->createNote($this->canvasId, $this->ownerId, $title);
        }

        $first = $this->searchEnvelopeAs('пагинация', $this->ownerId, ['page' => '1', 'perPage' => '2']);
        $this->assertSame(1, $first['page']);
        $this->assertSame(2, $first['perPage']);
        $this->assertSame(3, $first['total']);
        $this->assertCount(2, $first['items']);

        $second = $this->searchEnvelopeAs('пагинация', $this->ownerId, ['page' => '2', 'perPage' => '2']);
        $this->assertSame(3, $second['total']);
        $this->assertCount(1, $second['items']);
        $this->assertSame(
            [],
            array_intersect(
                array_column($first['items'], 'id'),
                array_column($second['items'], 'id'),
            ),
            'страницы поиска не пересекаются',
        );

        $beyond = $this->searchEnvelopeAs('пагинация', $this->ownerId, ['page' => '5', 'perPage' => '2']);
        $this->assertSame([], $beyond['items']);
        $this->assertSame(3, $beyond['total']);
    }

    public function testSearchRejectsInvalidPagination(): void
    {
        $e = $this->assertApiStatus(422, fn (): Response => $this->noteController->search($this->request(
            'GET',
            "/api/v1/canvases/{$this->canvasId}/search",
            ['id' => $this->canvasId],
            null,
            ['q' => 'план', 'page' => '0'],
            [],
            $this->ownerId,
        )), 'page=0');

        $this->assertSame('VALIDATION_FAILED', $e->errorCode());
    }

    public function testSearchReturnsSearchHitShapeOnly(): void
    {
        $hit = $this->searchAs('проект', $this->ownerId)[0];

        $this->assertSame(
            ['id', 'title', 'importance', 'matchedTag'],
            array_keys($hit),
            'SearchHit — ровно четыре поля (docs/openapi.yaml)',
        );
        $this->assertIsString($hit['id']);
        $this->assertIsInt($hit['importance']);
        $this->assertArrayNotHasKey('canvasId', $hit, 'полная Note не отдаётся');
        $this->assertArrayNotHasKey('tagIds', $hit, 'полная Note не отдаётся');
    }

    public function testSearchExcludesArchivedAndDeleted(): void
    {
        $this->assertSame([], $this->searchAs('Рутина', $this->ownerId), 'архивная заметка не ищется');
        $this->assertSame([], $this->searchAs('Удаляемая', $this->ownerId), 'архивная заметка не ищется');

        $goneId = $this->createNote($this->canvasId, $this->ownerId, 'Стираемая');
        $service = $this->service(NoteService::class);
        $service->archive($goneId, $this->ownerId);
        $service->deleteArchived($goneId, $this->ownerId);
        $this->assertSame([], $this->searchAs('Стираемая', $this->ownerId), 'стёртая не ищется');
    }

    public function testSearchTreatsWildcardsLiterally(): void
    {
        $percent = $this->searchAs('100%', $this->ownerId);
        $this->assertCount(1, $percent, '% должен искаться буквально');
        $this->assertSame('100% рост', $percent[0]['title']);

        $underscore = $this->searchAs('a_b', $this->ownerId);
        $this->assertCount(1, $underscore, '_ должен искаться буквально');
        $this->assertSame('A_B', $underscore[0]['title'], '_ не должен работать как одиночный символ');
    }

    public function testSearchWithEmptyQueryReturnsNothing(): void
    {
        $this->assertSame([], $this->searchAs('', $this->ownerId));
        $this->assertSame([], $this->searchAs('   ', $this->ownerId));
    }

    public function testSearchRequiresCanvasAccess(): void
    {
        $this->assertApiStatus(404, fn (): array => $this->searchAs('план', $this->strangerId));
        $this->assertApiStatus(404, fn (): array => $this->searchAs('план', null));
    }

    public function testSearchOnPublicLinkCanvasWorksAnonymously(): void
    {
        $this->setCanvasAccessLevel($this->canvasId, 'public');

        $found = $this->searchAs('план', null);

        $this->assertCount(1, $found);
        $this->assertSame('Антикризисный план', $found[0]['title']);
    }

    public function testPrivateNoteHiddenFromCanvasRightsInArchiveAndSearch(): void
    {
        $privateId = $this->createNote($this->canvasId, $this->ownerId, 'Секретный отчёт');
        $this->db->pdo()
            ->prepare("UPDATE notes SET visibility = 'private' WHERE id = :id")
            ->execute(['id' => $privateId]);

        // Пока заметка активна, автор находит её в поиске, editor — нет.
        $this->assertNotSame([], $this->searchAs('секретный', $this->ownerId));
        $this->assertSame([], $this->searchAs('секретный', $this->editorId));

        // Аноним на публичном канвасе — только public
        $this->setCanvasAccessLevel($this->canvasId, 'public');
        $this->assertSame([], $this->searchAs('секретный', null));

        // В архиве автор видит приватную заметку, editor — нет (права
        // канваса на private-заметку не распространяются).
        $this->db->pdo()
            ->prepare('UPDATE notes SET is_relevant = false WHERE id = :id')
            ->execute(['id' => $privateId]);

        $this->assertContains(
            $privateId,
            array_column($this->archiveAs($this->ownerId)['items'], 'id'),
        );
        $this->assertNotContains(
            $privateId,
            array_column($this->archiveAs($this->editorId)['items'], 'id'),
        );
        $this->assertSame([], $this->searchAs('секретный', $this->ownerId), 'архивная не ищется');
    }

    public function testInvalidBearerOnSearchIs401(): void
    {
        $middleware = new AuthMiddleware($this->jwt);
        $request = $this->request(
            'GET',
            "/api/v1/canvases/{$this->canvasId}/search",
            ['id' => $this->canvasId],
            null,
            ['q' => 'план'],
            ['authorization' => 'Bearer expired-or-broken'],
        );

        $this->assertApiStatus(401, fn (): Response => $middleware->process(
            $request,
            static fn (Request $r): Response => Response::json(['reached' => true]),
        ));
    }

    /**
     * @param array<string, string> $pagination
     *
     * @return array<string, mixed>
     */
    private function archiveAs(string $userId, array $pagination = []): array
    {
        $response = $this->noteController->archive($this->request(
            'GET',
            "/api/v1/canvases/{$this->canvasId}/archive",
            ['id' => $this->canvasId],
            null,
            $pagination,
            [],
            $userId,
        ));

        $this->assertSame(200, $response->status());

        return $this->json($response);
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function searchAs(string $q, ?string $userId): array
    {
        return $this->searchEnvelopeAs($q, $userId)['items'];
    }

    /**
     * @param array<string, string> $pagination
     *
     * @return array<string, mixed>
     */
    private function searchEnvelopeAs(string $q, ?string $userId, array $pagination = []): array
    {
        $response = $this->noteController->search($this->request(
            'GET',
            "/api/v1/canvases/{$this->canvasId}/search",
            ['id' => $this->canvasId],
            null,
            ['q' => $q] + $pagination,
            [],
            $userId,
        ));

        $this->assertSame(200, $response->status());

        return $this->json($response);
    }

    /**
     * @param array<string, mixed> $params
     *
     * @return list<array<string, mixed>>
     */
    private function rows(string $sql, array $params): array
    {
        $stmt = $this->db->pdo()->prepare($sql);
        $stmt->execute($params);

        return $stmt->fetchAll();
    }
}
