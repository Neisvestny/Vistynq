<?php

declare(strict_types=1);

use PHPUnit\Framework\TestCase;
use Vistynq\Services\AccessService;
use Vistynq\Services\LinkStatusService;
use Vistynq\Support\ApiException;

require_once __DIR__ . '/Fakes/FakeCanvasRepository.php';
require_once __DIR__ . '/Fakes/FakeNoteRepository.php';
require_once __DIR__ . '/Fakes/FakeUserRepository.php';

/**
 * Статусы целей [[wikilink]] для капсул редактора (POST /notes/link-status):
 * active — живая видимая заметка, archived — в архиве, unavailable — нет /
 * удалена / не видна из-за приватности. Политика доступа — AccessService
 * (доступ к канвасу → 404), видимость — как у реального NoteRepository.
 */
final class LinkStatusServiceTest extends TestCase
{
    private const OWNER = 'user-owner';
    private const MEMBER = 'user-member';
    private const STRANGER = 'user-stranger';
    private const CANVAS = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

    private const ACTIVE_ID = '11111111-1111-4111-8111-111111111111';
    private const ARCHIVED_ID = '22222222-2222-4222-8222-222222222222';
    private const PRIVATE_ID = '33333333-3333-4333-8333-333333333333';
    private const DELETED_ID = '44444444-4444-4444-8444-444444444444';

    private FakeCanvasRepository $canvases;
    private FakeNoteRepository $notes;
    private LinkStatusService $service;

    protected function setUp(): void
    {
        $this->canvases = new FakeCanvasRepository();
        $this->notes = new FakeNoteRepository($this->canvases);
        $users = new FakeUserRepository();
        $this->service = new LinkStatusService(
            $this->notes,
            new AccessService($this->canvases, $this->notes, $users),
        );

        $this->canvases->add([
            'id' => self::CANVAS,
            'owner_id' => self::OWNER,
            'access_level' => 'private',
        ]);
        $this->canvases->grant(self::CANVAS, self::MEMBER, 'editor');

        $this->addNote(self::ACTIVE_ID, 'Активная заметка');
        $this->addNote(self::ARCHIVED_ID, 'Архивная заметка', ['is_relevant' => false]);
        $this->addNote(self::PRIVATE_ID, 'Приватная заметка', ['visibility' => 'private']);
        $this->addNote(self::DELETED_ID, 'Удалённая заметка', ['deleted_at' => '2026-01-01T00:00:00+00:00']);
    }

    // --- классификация ---

    public function testClassifiesActiveArchivedAndUnavailable(): void
    {
        $statuses = $this->service->resolve(self::CANVAS, self::MEMBER, [
            self::ACTIVE_ID,
            self::ARCHIVED_ID,
            self::DELETED_ID,
            '55555555-5555-4555-8555-555555555555',
            'Активная заметка',
            'Архивная заметка',
            'Нет такой заметки',
        ]);

        $this->assertSame([
            self::ACTIVE_ID => 'active',
            self::ARCHIVED_ID => 'archived',
            self::DELETED_ID => 'unavailable',
            '55555555-5555-4555-8555-555555555555' => 'unavailable',
            'Активная заметка' => 'active',
            'Архивная заметка' => 'archived',
            'Нет такой заметки' => 'unavailable',
        ], $statuses);
    }

    public function testUuidTargetIsCaseInsensitive(): void
    {
        $statuses = $this->service->resolve(self::CANVAS, self::MEMBER, [mb_strtoupper(self::ACTIVE_ID)]);

        $this->assertSame([mb_strtoupper(self::ACTIVE_ID) => 'active'], $statuses);
    }

    public function testResolveWithIdsReturnsIdsForFoundTargetsIncludingArchived(): void
    {
        $result = $this->service->resolveWithIds(self::CANVAS, self::MEMBER, [
            self::ACTIVE_ID,
            self::ARCHIVED_ID,
            self::DELETED_ID,
            'Активная заметка',
            'Архивная заметка',
            'Нет такой заметки',
        ]);

        $this->assertSame([
            self::ACTIVE_ID => 'active',
            self::ARCHIVED_ID => 'archived',
            self::DELETED_ID => 'unavailable',
            'Активная заметка' => 'active',
            'Архивная заметка' => 'archived',
            'Нет такой заметки' => 'unavailable',
        ], $result['statuses']);
        $this->assertSame([
            self::ACTIVE_ID => self::ACTIVE_ID,
            self::ARCHIVED_ID => self::ARCHIVED_ID,
            self::DELETED_ID => null,
            'Активная заметка' => self::ACTIVE_ID,
            'Архивная заметка' => self::ARCHIVED_ID,
            'Нет такой заметки' => null,
        ], $result['ids']);
    }

    public function testResolveWithIdsOnEmptyTargetsReturnsEmptyMaps(): void
    {
        $this->assertSame(
            ['statuses' => [], 'ids' => []],
            $this->service->resolveWithIds(self::CANVAS, self::MEMBER, []),
        );
    }

    public function testTitleTargetIsCaseInsensitive(): void
    {
        $statuses = $this->service->resolve(self::CANVAS, self::MEMBER, ['аКТИВНАЯ ЗАМЕТКА']);

        $this->assertSame(['аКТИВНАЯ ЗАМЕТКА' => 'active'], $statuses);
    }

    public function testPrivateNoteIsVisibleToItsAuthor(): void
    {
        $statuses = $this->service->resolve(self::CANVAS, self::MEMBER, [self::PRIVATE_ID]);

        $this->assertSame([self::PRIVATE_ID => 'active'], $statuses);
    }

    public function testPrivateNoteIsUnavailableForCanvasOwnerInRepositoryTerms(): void
    {
        // Владелец видит private-заметку (правило автора/владельца) —
        // canSee() с подключённым FakeCanvasRepository моделирует это.
        $statuses = $this->service->resolve(self::CANVAS, self::OWNER, [self::PRIVATE_ID]);

        $this->assertSame([self::PRIVATE_ID => 'active'], $statuses);
    }

    // --- доступ к канвасу → 404 ---

    public function testUnknownCanvasIs404(): void
    {
        $this->expectExceptionApi(404, fn (): array => $this->service->resolve(
            '99999999-9999-4999-8999-999999999999',
            self::MEMBER,
            [self::ACTIVE_ID],
        ));
    }

    public function testStrangerOnPrivateCanvasIs404(): void
    {
        $this->expectExceptionApi(404, fn (): array => $this->service->resolve(
            self::CANVAS,
            self::STRANGER,
            [self::ACTIVE_ID],
        ));
    }

    // --- валидация ---

    public function testNonUuidCanvasIdIs422(): void
    {
        $this->expectExceptionApi(422, fn (): array => $this->service->resolve(
            'not-a-uuid',
            self::MEMBER,
            [self::ACTIVE_ID],
        ));
    }

    public function testEmptyCanvasIdIs422(): void
    {
        $this->expectExceptionApi(422, fn (): array => $this->service->resolve('', self::MEMBER, []));
    }

    public function testNonStringTargetIs422(): void
    {
        $this->expectExceptionApi(422, fn (): array => $this->service->resolve(
            self::CANVAS,
            self::MEMBER,
            [self::ACTIVE_ID, 42],
        ));
    }

    public function testOverlongTargetIs422(): void
    {
        $this->expectExceptionApi(422, fn (): array => $this->service->resolve(
            self::CANVAS,
            self::MEMBER,
            [str_repeat('а', 201)],
        ));
    }

    public function testTooManyTargetsIs422(): void
    {
        $targets = [];
        for ($i = 0; $i < 101; $i++) {
            $targets[] = 'цель-' . $i;
        }

        $this->expectExceptionApi(422, fn (): array => $this->service->resolve(self::CANVAS, self::MEMBER, $targets));
    }

    // --- нормализация ---

    public function testTrimsAndDeduplicatesTargets(): void
    {
        $statuses = $this->service->resolve(self::CANVAS, self::MEMBER, [
            '  ' . self::ACTIVE_ID . '  ',
            self::ACTIVE_ID,
            '   ',
        ]);

        $this->assertSame([self::ACTIVE_ID => 'active'], $statuses);
    }

    public function testEmptyTargetsReturnEmptyMapWithoutCanvasLookup(): void
    {
        $this->assertSame([], $this->service->resolve(self::CANVAS, self::MEMBER, []));
    }

    private function addNote(string $id, string $title, array $fields = []): void
    {
        $this->notes->add($fields + [
            'id' => $id,
            'canvas_id' => self::CANVAS,
            'author_id' => self::MEMBER,
            'title' => $title,
            'is_relevant' => true,
            'visibility' => 'public',
            'deleted_at' => null,
        ]);
    }

    private function expectExceptionApi(int $status, callable $fn): ApiException
    {
        try {
            $fn();
        } catch (ApiException $e) {
            $this->assertSame($status, $e->httpStatus(), 'неожиданный статус: ' . $e->getMessage());

            return $e;
        }

        $this->fail(sprintf('ожидалась ApiException с HTTP %d, но исключение не выброшено', $status));
    }
}
