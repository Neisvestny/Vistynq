<?php

declare(strict_types=1);

namespace Vistynq\Services;

use Vistynq\Repositories\CanvasRepositoryInterface;
use Vistynq\Repositories\NoteRepositoryInterface;
use Vistynq\Repositories\UserRepositoryInterface;
use Vistynq\Support\ApiException;

final class AccessService
{
    public function __construct(
        private readonly CanvasRepositoryInterface $canvases,
        private readonly NoteRepositoryInterface $notes,
        private readonly UserRepositoryInterface $users,
    ) {
    }

    /** @return array{role:string,canvas:array<string,mixed>} */
    public function getCanvasContext(string $canvasId, ?string $userId): array
    {
        $canvas = $this->canvases->findById($canvasId);
        if ($canvas === null) {
            throw ApiException::notFound();
        }

        $role = $this->getCanvasRole($canvas, $userId);
        if (!$this->canViewCanvas($canvas, $role)) {
            throw ApiException::notFound();
        }

        return ['role' => $role ?? 'none', 'canvas' => $canvas];
    }

    /** @return array{role:string,canvas:array<string,mixed>} */
    public function requireCanvasEdit(string $canvasId, string $userId): array
    {
        $ctx = $this->getCanvasContext($canvasId, $userId);
        if (!$this->canEditCanvas($ctx['role'])) {
            throw ApiException::forbidden();
        }

        return $ctx;
    }

    /** @return array{role:string,canvas:array<string,mixed>} */
    public function requireCanvasManage(string $canvasId, string $userId): array
    {
        $ctx = $this->getCanvasContext($canvasId, $userId);
        if (!$this->canManageCanvas($ctx['role'])) {
            throw ApiException::forbidden();
        }

        return $ctx;
    }

    /** @param array<string,mixed> $canvas */
    public function getCanvasRole(array $canvas, ?string $userId): ?string
    {
        if ($userId !== null && $canvas['owner_id'] === $userId) {
            return 'owner';
        }
        if ($userId !== null) {
            $accessRole = $this->canvases->findCanvasAccess($canvas['id'], $userId);
            if ($accessRole !== null) {
                return $accessRole;
            }
        }
        if ($canvas['access_level'] === 'public') {
            return 'viewer';
        }

        return null;
    }

    /** @param array<string,mixed> $canvas */
    public function canViewCanvas(array $canvas, ?string $role): bool
    {
        if ($role === null) {
            return false;
        }

        return true;
    }

    public function canEditCanvas(?string $role): bool
    {
        return $role === 'owner' || $role === 'editor';
    }

    public function canManageCanvas(?string $role): bool
    {
        return $role === 'owner';
    }

    /**
     * @return array{
     *     note:array<string,mixed>,
     *     canvas:array<string,mixed>,
     *     role:string,
     *     effectiveEdit:bool,
     *     effectiveView:bool,
     *     isAuthor:bool
     * }
     */
    public function getNoteContext(string $noteId, ?string $userId): array
    {
        $ctx = $this->buildNoteContext($noteId, $userId);
        if (!$ctx['effectiveView']) {
            throw ApiException::notFound();
        }

        return $ctx;
    }

    /**
     * @return array{
     *     note:array<string,mixed>,
     *     canvas:array<string,mixed>,
     *     role:string,
     *     effectiveEdit:bool,
     *     effectiveView:bool,
     *     isAuthor:bool
     * }
     */
    public function requireNoteEdit(string $noteId, string $userId): array
    {
        $ctx = $this->getNoteContext($noteId, $userId);
        if (!$ctx['effectiveEdit']) {
            throw ApiException::forbidden();
        }

        return $ctx;
    }

    /**
     * @return array{
     *     note:array<string,mixed>,
     *     canvas:array<string,mixed>,
     *     role:string,
     *     effectiveEdit:bool,
     *     effectiveView:bool,
     *     isAuthor:bool
     * }
     */
    public function requireNoteManage(string $noteId, string $userId): array
    {
        $ctx = $this->getNoteContext($noteId, $userId);
        if (!$this->canEditCanvas($ctx['role']) && !$ctx['isAuthor']) {
            throw ApiException::forbidden();
        }

        return $ctx;
    }

    /**
     * @return array{
     *     note:array<string,mixed>,
     *     canvas:array<string,mixed>,
     *     role:string,
     *     effectiveEdit:bool,
     *     effectiveView:bool,
     *     isAuthor:bool
     * }
     */
    public function requireNoteVisibilityManage(string $noteId, string $userId): array
    {
        $ctx = $this->getNoteContext($noteId, $userId);
        if ($ctx['canvas']['owner_id'] !== $userId && !$ctx['isAuthor']) {
            throw ApiException::forbidden();
        }

        return $ctx;
    }

    /**
     * @param array{
     *     role:string,
     *     effectiveEdit:bool,
     *     effectiveView:bool,
     *     isAuthor:bool
     * } $ctx
     */
    public function describeNoteRole(array $ctx): string
    {
        if ($ctx['role'] === 'owner' || $ctx['role'] === 'editor') {
            return $ctx['role'];
        }
        if ($ctx['isAuthor']) {
            return 'author';
        }


        return 'viewer';
    }

    public function assertVerified(string $userId): void
    {
        $user = $this->users->findById($userId);
        if ($user === null || !$user->isEmailVerified()) {
            throw ApiException::forbidden('EMAIL_NOT_VERIFIED', 'Email не подтверждён');
        }
    }

    /**
     * @return array{
     *     note:array<string,mixed>,
     *     canvas:array<string,mixed>,
     *     role:string,
     *     effectiveEdit:bool,
     *     effectiveView:bool,
     *     isAuthor:bool
     * }
     */

    private function buildNoteContext(string $noteId, ?string $userId): array
    {
        $note = $this->notes->findById($noteId);
        if ($note === null) {
            throw ApiException::notFound();
        }
        $canvas = $this->canvases->findById($note['canvas_id']);
        if ($canvas === null) {

            throw ApiException::notFound();
        }

        $canvasRole = $this->getCanvasRole($canvas, $userId);
        $isAuthor = $userId !== null && $note['author_id'] === $userId;
        $canViewCanvas = $this->canViewCanvas($canvas, $canvasRole);

        $effectiveView = $canViewCanvas
            && (((string) ($note['visibility'] ?? 'public')) === 'private'
                ? ($isAuthor || $canvasRole === 'owner')
                : true);


        $effectiveEdit = $this->canEditCanvas($canvasRole) && $effectiveView;

        return [
            'note' => $note,
            'canvas' => $canvas,
            'role' => $canvasRole ?? 'none',
            'effectiveEdit' => $effectiveEdit,
            'effectiveView' => $effectiveView,
            'isAuthor' => $isAuthor,
        ];
    }
}
