<?php

declare(strict_types=1);

namespace Vistynq\Controllers;

use Vistynq\Http\Request;
use Vistynq\Http\Response;
use Vistynq\Middleware\AuthMiddleware;
use Vistynq\Services\ArchiveService;
use Vistynq\Services\LinkStatusService;
use Vistynq\Services\NoteService;
use Vistynq\Services\SearchService;
use Vistynq\Support\ApiException;
use Vistynq\Support\Pagination;

/**
 * HTTP-обёртка над NoteService/ArchiveService/SearchService: статусы и тела
 * по docs/openapi.yaml (201 Note, 200 NoteDetail/Note, 204 без тела).
 */
final class NoteController
{
    public function __construct(
        private readonly NoteService $notes,
        private readonly ArchiveService $archive,
        private readonly SearchService $search,
        private readonly LinkStatusService $linkStatuses,
    ) {
    }

    public function create(Request $request): Response
    {
        $userId = AuthMiddleware::userId($request);
        $canvasId = (string) $request->routeParam('id');

        $note = $this->notes->create($canvasId, $userId, $request->json());

        return Response::json($note, 201);
    }

    public function fromText(Request $request): Response
    {
        $userId = AuthMiddleware::userId($request);
        $canvasId = (string) $request->routeParam('id');

        $note = $this->notes->createFromText(
            $canvasId,
            $userId,
            $request->multipartFields(),
            $request->multipartFile('file'),
        );

        return Response::json($note, 201);
    }

    public function show(Request $request): Response
    {
        $userId = AuthMiddleware::optionalUserId($request);
        $noteId = (string) $request->routeParam('id');

        return Response::json($this->notes->get($noteId, $userId));
    }

    /**
     * POST /notes/link-status: статусы целей [[wikilink]] для капсул
     * редактора (active|archived|unavailable) и id найденных целей —
     * для перехода по ссылке на заметку вне графа канваса (архив).
     * Тело: {canvasId, targets}.
     */
    public function linkStatus(Request $request): Response
    {
        $userId = AuthMiddleware::userId($request);
        $data = $request->json();
        $canvasId = isset($data['canvasId']) && is_string($data['canvasId']) ? $data['canvasId'] : '';
        $targets = $data['targets'] ?? null;
        if (!is_array($targets)) {
            throw ApiException::validation(['targets' => ['должно быть массивом']]);
        }

        $result = $this->linkStatuses->resolveWithIds($canvasId, $userId, $targets);

        // (object): цифровые ключи (заголовок «0») PHP иначе закодировал бы
        // как JSON-массив, а контракт — объект target => status / target => id.
        return Response::json([
            'statuses' => (object) $result['statuses'],
            'ids' => (object) $result['ids'],
        ]);
    }

    public function update(Request $request): Response
    {
        $userId = AuthMiddleware::userId($request);
        $noteId = (string) $request->routeParam('id');

        return Response::json($this->notes->updateManifest($noteId, $userId, $request->json()));
    }

    public function updateBody(Request $request): Response
    {
        $userId = AuthMiddleware::userId($request);
        $noteId = (string) $request->routeParam('id');

        return Response::json($this->notes->updateBody($noteId, $userId, $request->json()));
    }

    public function updatePosition(Request $request): Response
    {
        $userId = AuthMiddleware::userId($request);
        $canvasId = (string) $request->routeParam('id');
        $noteId = (string) $request->routeParam('noteId');

        $this->notes->updatePosition($canvasId, $noteId, $userId, $request->json());

        return Response::noContent();
    }

    public function delete(Request $request): Response
    {
        $userId = AuthMiddleware::userId($request);
        $noteId = (string) $request->routeParam('id');

        $this->notes->deleteActive($noteId, $userId);

        return Response::noContent();
    }

    public function restore(Request $request): Response
    {
        $userId = AuthMiddleware::userId($request);
        $noteId = (string) $request->routeParam('id');

        return Response::json($this->notes->restoreArchived($noteId, $userId));
    }

    public function archiveNote(Request $request): Response
    {
        $userId = AuthMiddleware::userId($request);
        $noteId = (string) $request->routeParam('id');

        return Response::json($this->notes->archive($noteId, $userId));
    }

    public function purge(Request $request): Response
    {
        $userId = AuthMiddleware::userId($request);
        $noteId = (string) $request->routeParam('id');

        $this->notes->deleteArchived($noteId, $userId);

        return Response::noContent();
    }

    public function archive(Request $request): Response
    {
        $userId = AuthMiddleware::userId($request);
        $canvasId = (string) $request->routeParam('id');
        $pagination = Pagination::fromRequest($request);
        $search = $request->query('q') !== null ? trim((string) $request->query('q')) : null;
        $search = $search !== '' ? $search : null;

        return Response::json($this->archive->get($canvasId, $userId, $pagination, $search));
    }

    public function search(Request $request): Response
    {
        $userId = AuthMiddleware::optionalUserId($request);
        $canvasId = (string) $request->routeParam('id');
        $q = (string) $request->query('q', '');
        $pagination = Pagination::fromRequest($request);

        return Response::json($this->search->search($canvasId, $userId, $q, $pagination));
    }
}
