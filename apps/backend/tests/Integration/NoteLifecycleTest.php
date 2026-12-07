<?php

declare(strict_types=1);

require_once __DIR__ . '/IntegrationTestCase.php';

use Vistynq\Http\Response;

/**
 * Жизненный цикл заметки (docs/ROADMAP.md R12, docs/openapi.yaml → Note/NoteDetail):
 * валидация манифеста, тело + парсинг [[wikilinks]], позиции, архив
 * (is_relevant=false), восстановление и окончательное удаление.
 */
final class NoteLifecycleTest extends IntegrationTestCase
{
    private string $ownerId;
    private string $editorId;
    private string $viewerId;
    private string $strangerId;
    private string $canvasId;
    private string $noteId;
    private string $tagId;
    private int $lastStatus = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->ownerId = $this->createUser();
        $this->editorId = $this->createUser();
        $this->viewerId = $this->createUser();
        $this->strangerId = $this->createUser();

        $this->canvasId = $this->createCanvas($this->ownerId, 'Заметки');
        $this->grantCanvasAccess($this->canvasId, $this->editorId, 'editor');
        $this->grantCanvasAccess($this->canvasId, $this->viewerId, 'viewer');

        $this->noteId = $this->createNote($this->canvasId, $this->ownerId, 'Заметка А');
        $this->tagId = $this->createTag($this->canvasId, 'метка');
    }

    public function testCreateReturnsFullNoteEntity(): void
    {
        $response = $this->noteController->create($this->request(
            'POST',
            "/api/v1/canvases/{$this->canvasId}/notes",
            ['id' => $this->canvasId],
            ['title' => '  Новая  ', 'x' => 12.5, 'y' => -3],
            [],
            [],
            $this->editorId,
        ));

        $this->assertSame(201, $response->status());
        $note = $this->json($response);

        $this->assertMatchesRegularExpression(
            '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i',
            $note['id'],
        );
        $this->assertSame($this->canvasId, $note['canvasId']);
        $this->assertSame($this->editorId, $note['authorId']);
        $this->assertSame('Новая', $note['title']);
        $this->assertSame(3, $note['importance']);
        $this->assertTrue($note['isRelevant']);
        $this->assertSame([], $note['tagIds']);
        $this->assertEqualsWithDelta(12.5, $note['x'], 0.0001);
        $this->assertEqualsWithDelta(-3.0, $note['y'], 0.0001);
        $this->assertSame(220, $note['width']);
        $this->assertNull($note['deletedAt']);
        $this->assertIso8601($note['createdAt'], 'note.createdAt');
        $this->assertIso8601($note['updatedAt'], 'note.updatedAt');
    }

    public function testCreateUsesDefaultTitleAndPosition(): void
    {
        $note = $this->json($this->noteController->create($this->request(
            'POST',
            "/api/v1/canvases/{$this->canvasId}/notes",
            ['id' => $this->canvasId],
            [],
            [],
            [],
            $this->ownerId,
        )));

        $this->assertSame('Без названия', $note['title']);
        $this->assertEqualsWithDelta(0.0, $note['x'], 0.0001);
        $this->assertEqualsWithDelta(0.0, $note['y'], 0.0001);
        $this->assertNull($note['height'], 'без height заметка остаётся с авто-высотой (null)');
    }

    public function testCreateEnforcesCanvasRightsAndVerification(): void
    {
        $unverified = $this->createUser(verified: false);

        $this->assertApiStatus(403, fn (): Response => $this->createNoteAs($this->viewerId));
        $this->assertApiStatus(404, fn (): Response => $this->createNoteAs($this->strangerId));

        $e = $this->assertApiStatus(403, fn (): Response => $this->createNoteAs($unverified));
        $this->assertSame('EMAIL_NOT_VERIFIED', $e->errorCode());
    }

    public function testCreateValidatesInput(): void
    {
        $cases = [
            'x не число' => ['x' => 'abc'],
            'y массив' => ['y' => []],
            'x NAN' => ['x' => NAN],
            'title длиннее 200' => ['title' => str_repeat('з', 201)],
            'height 39' => ['height' => 39],
            'height 401' => ['height' => 401],
            'height 900' => ['height' => 900],
            'height дробное' => ['height' => 120.5],
            'height массив' => ['height' => []],
        ];

        foreach ($cases as $label => $body) {
            $this->assertApiStatus(
                422,
                fn (): Response => $this->createNoteAs($this->ownerId, $body),
                $label,
            );
        }
    }

    /**
     * UI создаёт заметку с фикс-высотой 60 (NEW_NOTE_HEIGHT_PX) — она обязана
     * пройти валидацию 40..400 и персиститься в notes.height (0007).
     */
    public function testCreateAcceptsExplicitHeight(): void
    {
        $response = $this->createNoteAs($this->editorId, ['title' => 'С фикс-высотой', 'height' => 60]);

        $this->assertSame(201, $response->status());
        $note = $this->json($response);
        $this->assertSame(60, $note['height'], 'height из тела создания возвращается в Note');
        $this->assertSame(
            60,
            (int) $this->noteRow((string) $note['id'])['height'],
            'фикс-высота сохранена в notes.height',
        );
    }

    public function testGetReturnsFlatNoteDetail(): void
    {
        $response = $this->noteController->show($this->request(
            'GET',
            "/api/v1/notes/{$this->noteId}",
            ['id' => $this->noteId],
            null,
            [],
            [],
            $this->ownerId,
        ));

        $this->assertSame(200, $response->status());
        $detail = $this->json($response);

        // docs/api.md: NoteDetail — плоский объект, а не {note, access}
        $this->assertArrayNotHasKey('note', $detail);
        $this->assertArrayNotHasKey('access', $detail);
        $this->assertArrayHasKey('bodyMd', $detail);
        $this->assertSame('', $detail['bodyMd']);
        $this->assertSame('owner', $detail['myRole']);
        $this->assertSame($this->noteId, $detail['id']);
        $this->assertSame($this->canvasId, $detail['canvasId']);
        $this->assertSame($this->ownerId, $detail['authorId']);
        $this->assertSame('R11/R12 Test', $detail['authorDisplayName']);
        $this->assertArrayNotHasKey('authorAvatarUrl', $detail, 'аватара нет — ключ не добавляется');
        $this->assertSame([], $detail['tagIds']);
        $this->assertNull($detail['deletedAt']);
    }

    public function testAuthorWithoutCanvasGrantIs404OnOwnNote(): void
    {
        // Полный лок-аут: авторство без членства в канвасе не даёт доступа —
        // и на канвас, и по прямой ссылке на заметку приходит 404.
        $authorId = $this->createUser();
        $noteId = $this->createNote($this->canvasId, $authorId, 'Чужая для канваса');

        $this->assertApiStatus(404, fn (): Response => $this->noteController->show($this->request(
            'GET',
            "/api/v1/notes/{$noteId}",
            ['id' => $noteId],
            null,
            [],
            [],
            $authorId,
        )));
    }

    public function testAuthorWithCanvasGrantReadsOwnNoteAsAuthor(): void
    {
        // Участник-автор видит свою заметку; свёртка ролей — 'author'.
        $authorId = $this->createUser();
        $this->grantCanvasAccess($this->canvasId, $authorId, 'viewer');
        $noteId = $this->createNote($this->canvasId, $authorId, 'Своя на чужом канвасе');

        $detail = $this->json($this->noteController->show($this->request(
            'GET',
            "/api/v1/notes/{$noteId}",
            ['id' => $noteId],
            null,
            [],
            [],
            $authorId,
        )));

        $this->assertSame('author', $detail['myRole']);
        $this->assertSame($authorId, $detail['authorId']);
    }

    public function testGetByStrangerIs404(): void
    {
        $this->assertApiStatus(404, fn (): Response => $this->noteController->show($this->request(
            'GET',
            "/api/v1/notes/{$this->noteId}",
            ['id' => $this->noteId],
            null,
            [],
            [],
            $this->strangerId,
        )));
    }

    public function testGetByAnonymousOnPrivateNoteIs404(): void
    {
        $this->assertApiStatus(404, fn (): Response => $this->noteController->show($this->request(
            'GET',
            "/api/v1/notes/{$this->noteId}",
            ['id' => $this->noteId],
        )));
    }

    public function testPatchManifestValidation(): void
    {
        $cases = [
            'importance выше диапазона' => ['importance' => 99],
            'importance ниже диапазона' => ['importance' => 0],
            'importance не целое' => ['importance' => 2.5],
            'title пустой' => ['title' => ''],
            'title не строка' => ['title' => 7],
            'tagIds не массив' => ['tagIds' => 'nope'],
            'tagIds с мусором' => ['tagIds' => ['not-a-uuid']],
            'tagIds неизвестный тег' => ['tagIds' => [$this->uuid()]],
        ];

        foreach ($cases as $label => $body) {
            $this->assertApiStatus(422, fn (): Response => $this->patchManifest($body, $this->ownerId), $label);
        }
    }

    public function testPatchManifestRejectsForeignCanvasTag(): void
    {
        $foreignCanvas = $this->createCanvas($this->strangerId, 'Чужой');
        $foreignTag = $this->createTag($foreignCanvas, 'чужая метка');

        $e = $this->assertApiStatus(
            422,
            fn (): Response => $this->patchManifest(['tagIds' => [$foreignTag]], $this->ownerId),
        );

        $this->assertSame('VALIDATION_FAILED', $e->errorCode());
        $this->assertStringContainsString('канвас', implode(' ', $e->errorDetails()['tagIds'] ?? []));
    }

    public function testPatchManifestAppliesAndSyncsTags(): void
    {
        $detail = $this->json($this->patchManifest([
            'title' => 'Обновлённая',
            'importance' => 5,
            'tagIds' => [$this->tagId],
        ], $this->editorId));

        $this->assertSame(200, $this->lastStatus);
        $this->assertSame('Обновлённая', $detail['title']);
        $this->assertSame(5, $detail['importance']);
        $this->assertTrue($detail['isRelevant'], 'манифест больше не меняет актуальность');
        $this->assertSame([$this->tagId], $detail['tagIds']);
        $this->assertSame('editor', $detail['myRole']);
        $this->assertIso8601($detail['updatedAt'], 'note.updatedAt');

        $this->assertSame(1, $this->countRows('SELECT count(*) FROM note_tags WHERE note_id = :id', ['id' => $this->noteId]));

        $this->json($this->patchManifest(['tagIds' => []], $this->editorId));
        $this->assertSame(0, $this->countRows('SELECT count(*) FROM note_tags WHERE note_id = :id', ['id' => $this->noteId]));
    }

    public function testManifestCannotChangeRelevance(): void
    {
        // Архив — отдельный endpoint: PATCH с isRelevant не должен архивировать.
        $this->patchManifest(['isRelevant' => 'false'], $this->ownerId);

        $this->assertSame(200, $this->lastStatus);
        $this->assertTrue(
            $this->pdoBool($this->noteRow($this->noteId)['is_relevant']),
            'isRelevant через манифест больше не меняется',
        );
    }

    public function testPatchManifestEnforcesRoles(): void
    {
        $this->assertApiStatus(403, fn (): Response => $this->patchManifest(['title' => 'X'], $this->viewerId));
        $this->assertApiStatus(404, fn (): Response => $this->patchManifest(['title' => 'X'], $this->strangerId));
        $this->assertSame('Заметка А', $this->noteRow($this->noteId)['title']);
    }

    public function testAuthorWithoutGrantCannotEditOrPurge(): void
    {
        // Грантов на заметку больше нет: без членства в канвасе автор
        // получает 404 и на редактирование, и на purge.
        $authorId = $this->createUser();
        $noteId = $this->createNote($this->canvasId, $authorId, 'По инвайту');

        $this->assertApiStatus(404, fn (): Response => $this->patchManifest(['title' => 'Переименовано'], $authorId, $noteId));
        $this->assertSame('По инвайту', $this->noteRow($noteId)['title']);

        $this->assertApiStatus(404, fn (): Response => $this->noteController->purge($this->request(
            'DELETE',
            "/api/v1/notes/{$noteId}/purge",
            ['id' => $noteId],
            null,
            [],
            [],
            $authorId,
        )));
    }

    public function testPutBodyParsesWikilinksWithoutDuplicates(): void
    {
        $targetId = $this->createNote($this->canvasId, $this->ownerId, 'Цель');
        $body = sprintf('[[Цель]] и снова [[Цель]] и [[%s]] и [[Не существует]]', $targetId);

        $detail = $this->json($this->putBody($body, $this->editorId));

        $this->assertSame(200, $this->lastStatus);
        $this->assertSame($body, $detail['bodyMd']);

        $rows = $this->rows('SELECT to_note_id, raw_target, resolved FROM indirect_links WHERE from_note_id = :id ORDER BY raw_target', ['id' => $this->noteId]);
        $this->assertCount(3, $rows, 'повторяющаяся цель не должна плодить дубли строк');
        $this->assertSame(2, count(array_filter($rows, static fn (array $r): bool => $r['to_note_id'] !== null)));
        $this->assertSame(1, count(array_filter($rows, static fn (array $r): bool => $r['to_note_id'] === null)));
    }

    public function testPutBodyRemovesStaleLinks(): void
    {
        $this->putBody('[[$this->noteId]]', $this->editorId);
        $this->assertSame(1, $this->countRows('SELECT count(*) FROM indirect_links WHERE from_note_id = :id', ['id' => $this->noteId]));

        $this->putBody('Без ссылок вовсе', $this->editorId);
        $this->assertSame(
            0,
            $this->countRows('SELECT count(*) FROM indirect_links WHERE from_note_id = :id', ['id' => $this->noteId]),
            'старые линки обязаны уйти вместе с новым телом',
        );
    }

    public function testPutBodyAcceptsEmptyBody(): void
    {
        // Регрессия: полное удаление текста в редакторе должно сохраняться (пустое тело).
        $this->putBody('[[$this->noteId]]', $this->editorId);

        $detail = $this->json($this->putBody('', $this->editorId));

        $this->assertSame(200, $this->lastStatus);
        $this->assertSame('', $detail['bodyMd']);
        $this->assertSame('', $this->noteRow($this->noteId)['body_md']);
        $this->assertSame(
            0,
            $this->countRows('SELECT count(*) FROM indirect_links WHERE from_note_id = :id', ['id' => $this->noteId]),
            'пустое тело должно убрать старые линки',
        );
    }

    public function testPutBodyValidationDoesNotTouchStoredLinks(): void
    {
        $this->putBody('[[Цель]]', $this->editorId);
        $before = $this->countRows('SELECT count(*) FROM indirect_links WHERE from_note_id = :id', ['id' => $this->noteId]);

        $this->assertApiStatus(422, fn (): Response => $this->putBody(123, $this->editorId));

        $this->assertSame(
            $before,
            $this->countRows('SELECT count(*) FROM indirect_links WHERE from_note_id = :id', ['id' => $this->noteId]),
            'ошибка валидации не должна менять линки',
        );
        $this->assertSame(
            '[[Цель]]',
            $this->noteRow($this->noteId)['body_md'],
            'ошибка валидации не должна менять тело',
        );
    }

    public function testUpdatePositionValidatesAndPersists(): void
    {
        $this->assertNull($this->noteRow($this->noteId)['height'], 'высота по умолчанию — null (авто по контенту)');

        $this->assertApiStatus(422, fn (): Response => $this->patchPosition(['x' => 'abc']));
        $this->assertApiStatus(422, fn (): Response => $this->patchPosition(['y' => []]));
        $this->assertApiStatus(422, fn (): Response => $this->patchPosition(['width' => 39]));
        $this->assertApiStatus(422, fn (): Response => $this->patchPosition(['width' => 401]));
        $this->assertApiStatus(422, fn (): Response => $this->patchPosition(['width' => 900]));
        $this->assertApiStatus(422, fn (): Response => $this->patchPosition(['width' => 300.5]));
        $this->assertApiStatus(422, fn (): Response => $this->patchPosition(['height' => 39]));
        $this->assertApiStatus(422, fn (): Response => $this->patchPosition(['height' => 401]));
        $this->assertApiStatus(422, fn (): Response => $this->patchPosition(['height' => 900]));
        $this->assertApiStatus(422, fn (): Response => $this->patchPosition(['height' => 120.5]));

        // Границы 40..400 валидны (0008_note_size_limits, 0009_note_min_size_60, 0012_note_min_size_40).
        $boundary = $this->patchPosition(['width' => 40, 'height' => 400], $this->editorId);
        $this->assertSame(204, $boundary->status());

        $response = $this->patchPosition(['x' => 42.5, 'y' => 10, 'width' => 400, 'height' => 160], $this->editorId);
        $this->assertSame(204, $response->status());
        $this->assertSame('', $response->body(), '204 обязан приходить без тела');

        $row = $this->noteRow($this->noteId);
        $this->assertSame(42.5, (float) $row['x']);
        $this->assertSame(10.0, (float) $row['y']);
        $this->assertSame(400, (int) $row['width']);
        $this->assertSame(160, (int) $row['height']);

        // height: null валидатор пропускает как отсутствующее поле — значение не трогаем.
        $this->patchPosition(['height' => null], $this->editorId);
        $this->assertSame(160, (int) $this->noteRow($this->noteId)['height'], 'null не сбрасывает высоту');
    }

    public function testUpdatePositionEnforcesCanvasRights(): void
    {
        $this->assertApiStatus(403, fn (): Response => $this->patchPosition(['x' => 1], $this->viewerId));
        $this->assertApiStatus(404, fn (): Response => $this->patchPosition(['x' => 1], $this->strangerId));
    }

    public function testUpdatePositionRejectsNoteFromAnotherCanvas(): void
    {
        $otherCanvas = $this->createCanvas($this->ownerId, 'Другой');
        $foreignNote = $this->createNote($otherCanvas, $this->ownerId, 'Чужая');

        $this->assertApiStatus(404, fn (): Response => $this->patchPosition(['x' => 1], $this->ownerId, $foreignNote));
        $this->assertApiStatus(404, fn (): Response => $this->patchPosition(['x' => 1], $this->ownerId, $this->uuid()));
    }

    public function testDeletePermanentlyRemovesActiveNote(): void
    {
        $delete = $this->noteController->delete($this->request(
            'DELETE',
            "/api/v1/notes/{$this->noteId}",
            ['id' => $this->noteId],
            null,
            [],
            [],
            $this->ownerId,
        ));

        $this->assertSame(204, $delete->status());
        $this->assertSame('', $delete->body());
        $this->assertNull($this->noteRow($this->noteId), 'DELETE заметки — окончательное удаление');
        $this->assertSame(
            [],
            $this->rows('SELECT note_id FROM deleted_notes WHERE note_id = :id', ['id' => $this->noteId]),
            'tombstone больше не создаётся',
        );
    }

    public function testArchivePreservesNoteAndLinksUntilRestore(): void
    {
        $targetId = $this->createNote($this->canvasId, $this->ownerId, 'Цель архива');
        $this->insertIndirectLink($this->noteId, $targetId, '[[Цель архива]]', true);
        $this->patchPosition(['x' => 123.5, 'y' => 45, 'width' => 260, 'height' => 200], $this->editorId, $targetId);

        $archive = $this->archiveNote($targetId, $this->ownerId);
        $this->assertSame(200, $archive->status());
        $archived = $this->json($archive);
        $this->assertSame($targetId, $archived['id']);
        $this->assertFalse($archived['isRelevant']);
        $this->assertNull($archived['deletedAt'], 'архив не soft-delete');

        $row = $this->noteRow($targetId);
        $this->assertFalse($this->pdoBool($row['is_relevant']));
        $this->assertNull($row['deleted_at']);
        $this->assertSame('Цель архива', $row['title'], 'архив сохраняет данные');
        $this->assertSame(123.5, (float) $row['x'], 'архив сохраняет позицию');
        $this->assertSame(200, (int) $row['height']);
        $this->assertSame(
            1,
            $this->countRows(
                'SELECT count(*) FROM indirect_links WHERE from_note_id = :id AND to_note_id = :target',
                ['id' => $this->noteId, 'target' => $targetId],
            ),
            'ссылки на архивную заметку сохраняются',
        );

        // Архивная заметка редактируется: открывается из диалога архива.
        $patched = $this->patchManifest(['title' => 'Название в архиве'], $this->ownerId, $targetId);
        $this->assertSame(200, $patched->status());
        $this->assertSame('Название в архиве', $this->noteRow($targetId)['title']);
        $moved = $this->patchPosition(['x' => 77], $this->ownerId, $targetId);
        $this->assertSame(204, $moved->status(), 'position archived');
        $this->assertSame(77.0, (float) $this->noteRow($targetId)['x']);

        $restore = $this->restoreNote($targetId, $this->ownerId);
        $this->assertSame(200, $restore->status());
        $restored = $this->json($restore);
        $this->assertTrue($restored['isRelevant']);
        $this->assertNull($restored['deletedAt']);
        $this->assertSame(77.0, (float) $this->noteRow($targetId)['x'], 'позиция сохраняется при восстановлении');
        $this->assertSame(
            1,
            $this->countRows(
                'SELECT count(*) FROM indirect_links WHERE from_note_id = :id AND to_note_id = :target',
                ['id' => $this->noteId, 'target' => $targetId],
            ),
            'ссылки не пересобираются и остаются валидными',
        );
    }

    public function testArchivePermissions(): void
    {
        $this->assertApiStatus(403, fn (): Response => $this->archiveNote($this->noteId, $this->viewerId));
        $this->assertApiStatus(404, fn (): Response => $this->archiveNote($this->noteId, $this->strangerId));

        $archivedId = $this->createNote($this->canvasId, $this->ownerId, 'Архивная');
        $this->archiveNote($archivedId, $this->ownerId);
        $this->assertApiStatus(403, fn (): Response => $this->restoreNote($archivedId, $this->viewerId));
        $this->assertApiStatus(404, fn (): Response => $this->restoreNote($archivedId, $this->strangerId));
    }

    public function testRestoreUnknownNoteIs404(): void
    {
        $this->assertApiStatus(404, fn (): Response => $this->restoreNote($this->uuid(), $this->ownerId));
    }

    public function testPurgeArchivedNoteRemovesEverything(): void
    {
        $targetId = $this->createNote($this->canvasId, $this->ownerId, 'Цель purge');
        $sourceId = $this->createNote($this->canvasId, $this->ownerId, 'Источник');
        $this->insertIndirectLink($sourceId, $targetId, '[[Цель purge]]', true);
        // Опечатка не ссылается на заметку — purge её не трогает.
        $typoId = $this->insertIndirectLink($sourceId, null, '[[Опечатка]]', false);

        $this->archiveNote($targetId, $this->ownerId);
        $purge = $this->purgeNote($targetId, $this->ownerId);

        $this->assertSame(204, $purge->status());
        $this->assertSame('', $purge->body());
        $this->assertNull($this->noteRow($targetId), 'purge обязан удалять строку notes');
        $this->assertSame(
            [],
            $this->rows('SELECT note_id FROM deleted_notes WHERE note_id = :id', ['id' => $targetId]),
            'tombstone больше не создаётся',
        );
        $this->assertSame(
            [],
            $this->rows(
                'SELECT id FROM indirect_links WHERE to_note_id = :id OR deleted_target_id = :id',
                ['id' => $targetId],
            ),
            'все ссылки на стёртую заметку удалены',
        );

        $typo = $this->rows('SELECT * FROM indirect_links WHERE id = :id', ['id' => $typoId]);
        $this->assertCount(1, $typo, 'неразрешённая ссылка не относится к заметке');
        $this->assertNull($typo[0]['to_note_id']);

        // После окончательного удаления восстановление невозможно.
        $this->assertApiStatus(404, fn (): Response => $this->restoreNote($targetId, $this->ownerId));
    }

    public function testPurgeRejectsActiveNote(): void
    {
        $e = $this->assertApiStatus(409, fn (): Response => $this->purgeNote($this->noteId, $this->ownerId));
        $this->assertSame('CONFLICT', $e->errorCode());
        $this->assertNotNull($this->noteRow($this->noteId));
    }

    public function testRestorePurgedNoteIs404(): void
    {
        $targetId = $this->createNote($this->canvasId, $this->ownerId, 'Секретная');
        $this->archiveNote($targetId, $this->ownerId);
        $this->purgeNote($targetId, $this->ownerId);

        $this->assertApiStatus(404, fn (): Response => $this->restoreNote($targetId, $this->strangerId));
        $this->assertApiStatus(404, fn (): Response => $this->restoreNote($targetId, $this->ownerId));
    }

    /**
     * @param array<string, mixed> $body
     */
    private function createNoteAs(string $userId, array $body = []): Response
    {
        return $this->noteController->create($this->request(
            'POST',
            "/api/v1/canvases/{$this->canvasId}/notes",
            ['id' => $this->canvasId],
            $body,
            [],
            [],
            $userId,
        ));
    }

    /**
     * @param array<string, mixed> $body
     */
    private function patchManifest(array $body, string $userId, ?string $noteId = null): Response
    {
        $id = $noteId ?? $this->noteId;
        $response = $this->noteController->update($this->request(
            'PATCH',
            "/api/v1/notes/{$id}",
            ['id' => $id],
            $body,
            [],
            [],
            $userId,
        ));
        $this->lastStatus = $response->status();

        return $response;
    }

    private function putBody(mixed $bodyMd, string $userId): Response
    {
        $response = $this->noteController->updateBody($this->request(
            'PUT',
            "/api/v1/notes/{$this->noteId}/body",
            ['id' => $this->noteId],
            ['bodyMd' => $bodyMd],
            [],
            [],
            $userId,
        ));
        $this->lastStatus = $response->status();

        return $response;
    }

    /**
     * @param array<string, mixed> $body
     */
    private function patchPosition(array $body, ?string $userId = null, ?string $noteId = null): Response
    {
        return $this->noteController->updatePosition($this->request(
            'PATCH',
            "/api/v1/canvases/{$this->canvasId}/nodes/" . ($noteId ?? $this->noteId),
            ['id' => $this->canvasId, 'noteId' => $noteId ?? $this->noteId],
            $body,
            [],
            [],
            $userId ?? $this->ownerId,
        ));
    }

    private function archiveNote(string $noteId, string $userId): Response
    {
        return $this->noteController->archiveNote($this->request(
            'POST',
            "/api/v1/notes/{$noteId}/archive",
            ['id' => $noteId],
            null,
            [],
            [],
            $userId,
        ));
    }

    private function purgeNote(string $noteId, string $userId): Response
    {
        return $this->noteController->purge($this->request(
            'DELETE',
            "/api/v1/notes/{$noteId}/purge",
            ['id' => $noteId],
            null,
            [],
            [],
            $userId,
        ));
    }

    private function restoreNote(string $noteId, string $userId): Response
    {
        return $this->noteController->restore($this->request(
            'POST',
            "/api/v1/notes/{$noteId}/restore",
            ['id' => $noteId],
            null,
            [],
            [],
            $userId,
        ));
    }

    private function insertIndirectLink(string $from, ?string $to, string $rawTarget, bool $resolved): string
    {
        $stmt = $this->db->pdo()->prepare(
            'INSERT INTO indirect_links (from_note_id, to_note_id, raw_target, resolved)
             VALUES (:from, :to, :raw, :resolved) RETURNING id'
        );
        // PDO приводит false к '' — Postgres для boolean ждёт 'true'/'false'
        $stmt->execute([
            'from' => $from,
            'to' => $to,
            'raw' => $rawTarget,
            'resolved' => $resolved ? 'true' : 'false',
        ]);

        return (string) $stmt->fetchColumn();
    }

    /**
     * Postgres отдаёт boolean как 't'/'f' в строковом режиме — приводим к PHP bool.
     */
    private function pdoBool(mixed $value): bool
    {
        if (is_bool($value)) {
            return $value;
        }

        return in_array($value, [true, 't', 'true', '1', 1], true);
    }

    /**
     * @return array<string, mixed>|null
     */
    private function noteRow(string $id): ?array
    {
        $rows = $this->rows('SELECT * FROM notes WHERE id = :id', ['id' => $id]);

        return $rows[0] ?? null;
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

    /**
     * @param array<string, mixed> $params
     */
    private function countRows(string $sql, array $params): int
    {
        $stmt = $this->db->pdo()->prepare($sql);
        $stmt->execute($params);

        return (int) $stmt->fetchColumn();
    }
}
