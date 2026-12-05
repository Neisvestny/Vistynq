<?php

declare(strict_types=1);

use PHPUnit\Framework\TestCase;
use Vistynq\Services\GraphService;

require_once __DIR__ . '/Fakes/FakeNoteRepository.php';
require_once __DIR__ . '/Fakes/FakeTagRepository.php';
require_once __DIR__ . '/Fakes/FakeIndirectLinkRepository.php';

/**
 * Unit-тесты сборки /graph (roadmap R17: GraphService вынесен из
 * CanvasController — тонкие контроллеры; фейки репозиториев без PDO, R15).
 *
 * Контракт (docs/api.md): узлы/рёбра без доступа к концу исключаются,
 * архивные заметки не попадают в граф, кросс-канвасные цели не
 * раскрываются вовсе. Прямые связи удалены — все рёбра индиректные.
 */
final class GraphServiceTest extends TestCase
{
    private const CANVAS = 'canvas-1';
    private const OTHER_CANVAS = 'canvas-2';

    private FakeNoteRepository $notes;
    private FakeTagRepository $tags;
    private FakeIndirectLinkRepository $indirectLinks;
    private GraphService $service;

    protected function setUp(): void
    {
        $this->notes = new FakeNoteRepository();
        $this->tags = new FakeTagRepository();
        $this->indirectLinks = new FakeIndirectLinkRepository();
        $this->service = new GraphService($this->notes, $this->tags, $this->indirectLinks);

        foreach (['note-1', 'note-2'] as $id) {
            $row = [
                'id' => $id,
                'canvas_id' => self::CANVAS,
                'author_id' => 'user-1',
                'title' => 'Заметка ' . $id,
                'importance' => 4,
                'is_relevant' => true,
                'x' => 10.5,
                'y' => 20.0,
                'width' => 240,
                'deleted_at' => null,
            ];
            // Строка без колонки height (старые фейки/запросы): сервис обязан вернуть null.
            if ($id === 'note-1') {
                $row['height'] = 160;
            }
            $this->notes->add($row);
        }
        $this->notes->add([
            'id' => 'note-foreign',
            'canvas_id' => self::OTHER_CANVAS,
            'author_id' => 'user-2',
            'title' => 'Чужая',
            'importance' => 1,
            'is_relevant' => true,
            'x' => 0.0,
            'y' => 0.0,
            'width' => 200,
            'deleted_at' => null,
        ]);
    }

    public function testBuildsNodesWithCastedFields(): void
    {
        $graph = $this->service->build(self::CANVAS, 'user-1', 'owner');

        $this->assertCount(2, $graph['nodes']);
        $node = $graph['nodes'][0];
        $this->assertSame('note-1', $node['id']);
        $this->assertSame('Заметка note-1', $node['title']);
        $this->assertSame(4, $node['importance']);
        $this->assertTrue($node['isRelevant']);
        $this->assertSame(10.5, $node['x']);
        $this->assertSame(240, $node['width']);
        $this->assertSame(160, $node['height'], 'фиксированная высота ноды из 0007');
        $this->assertNull($graph['nodes'][1]['height'], 'без height в строке — null (авто)');
        $this->assertNull($node['deletedAt']);
        $this->assertSame([], $node['tags']);
    }

    public function testAttachesTagNamesToNodes(): void
    {
        $this->tags->setNoteTagNames('note-1', ['важное', 'idea']);

        $graph = $this->service->build(self::CANVAS, 'user-1', 'owner');

        $this->assertSame(['важное', 'idea'], $graph['nodes'][0]['tags']);
        $this->assertSame([], $graph['nodes'][1]['tags']);
    }

    public function testMapsCanvasTags(): void
    {
        $this->tags->add(['id' => 'tag-1', 'canvas_id' => self::CANVAS, 'name' => 'idea', 'color' => '#ff0000']);

        $graph = $this->service->build(self::CANVAS, 'user-1', 'owner');

        $this->assertSame(
            [['id' => 'tag-1', 'name' => 'idea', 'color' => '#ff0000']],
            $graph['tags'],
        );
    }

    public function testIndirectEdgeResolvedToVisibleTargetIsEmitted(): void
    {
        $this->indirectLinks->add([
            'id' => 'il-1',
            'from_note_id' => 'note-1',
            'to_note_id' => 'note-2',
            'raw_target' => '[[note-2]]',
            'resolved' => true,
        ]);

        $graph = $this->service->build(self::CANVAS, 'user-1', 'owner');

        $this->assertSame(
            [['id' => 'il-1', 'type' => 'indirect', 'from' => 'note-1', 'to' => 'note-2']],
            $graph['edges'],
        );
    }

    public function testUnresolvedLinkProducesNoEdge(): void
    {
        $this->indirectLinks->add([
            'id' => 'il-typo',
            'from_note_id' => 'note-1',
            'to_note_id' => null,
            'raw_target' => '[[Опечатка]]',
            'resolved' => false,
        ]);

        foreach (['owner', 'editor', 'viewer', 'none'] as $role) {
            $graph = $this->service->build(self::CANVAS, 'user-1', $role);

            $this->assertSame([], $graph['edges'], 'роль ' . $role . ' не должна получать ребро на опечатку');
        }
    }

    public function testIndirectEdgeAcrossCanvasesIsDroppedEntirely(): void
    {
        $this->indirectLinks->add([
            'id' => 'il-3',
            'from_note_id' => 'note-1',
            'to_note_id' => 'note-foreign',
            'raw_target' => '[[чужая]]',
            'resolved' => true,
        ]);

        $graph = $this->service->build(self::CANVAS, 'user-1', 'owner');

        $this->assertSame([], $graph['edges']);
    }

    public function testEmptyCanvasProducesEmptyPayload(): void
    {
        $graph = $this->service->build('no-such-canvas', null, 'viewer');

        $this->assertSame(['nodes' => [], 'edges' => [], 'tags' => []], $graph);
    }

    // --- Архив: заметка вне графа, ссылки на неё не рендерятся ---

    public function testArchivedNoteAndItsEdgesAreExcludedFromGraph(): void
    {
        $this->notes->setArchiveState('note-2', true);
        $this->indirectLinks->add([
            'id' => 'il-archived',
            'from_note_id' => 'note-1',
            'to_note_id' => 'note-2',
            'raw_target' => '[[note-2]]',
            'resolved' => true,
        ]);

        foreach (['owner', 'editor', 'viewer', 'none'] as $role) {
            $graph = $this->service->build(self::CANVAS, 'user-1', $role);

            $this->assertSame(['note-1'], array_column($graph['nodes'], 'id'), 'role=' . $role);
            $this->assertSame([], $graph['edges'], 'ссылка на архивную заметку не рендерится, role=' . $role);
        }
    }
}
