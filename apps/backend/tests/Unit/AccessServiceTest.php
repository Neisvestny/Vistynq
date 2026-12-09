<?php

declare(strict_types=1);

use PHPUnit\Framework\TestCase;
use Vistynq\Models\User;
use Vistynq\Services\AccessService;
use Vistynq\Support\ApiException;

require_once __DIR__ . '/Fakes/FakeCanvasRepository.php';
require_once __DIR__ . '/Fakes/FakeNoteRepository.php';
require_once __DIR__ . '/Fakes/FakeUserRepository.php';


final class AccessServiceTest extends TestCase
{
    private FakeCanvasRepository $canvases;
    private FakeNoteRepository $notes;
    private FakeUserRepository $users;
    private AccessService $service;

    private const OWNER = 'user-owner';
    private const INVITED = 'user-invited';
    private const STRANGER = 'user-stranger';
    private const CANVAS = 'canvas-1';
    private const NOTE = 'note-1';

    protected function setUp(): void
    {
        $this->canvases = new FakeCanvasRepository();
        $this->notes = new FakeNoteRepository();
        $this->users = new FakeUserRepository();
        $this->service = new AccessService($this->canvases, $this->notes, $this->users);

        $this->canvases->add([
            'id' => self::CANVAS,
            'owner_id' => self::OWNER,
            'access_level' => 'private',
        ]);
        $this->notes->add([
            'id' => self::NOTE,
            'canvas_id' => self::CANVAS,
            'author_id' => self::INVITED,
        ]);
    }


    public function testMissingCanvasIs404(): void
    {
        $e = $this->expectExceptionApi(404, fn (): mixed => $this->service->getCanvasContext('no-such', self::OWNER));
        $this->assertSame('NOT_FOUND', $e->errorCode());
    }

    public function testPrivateCanvasWithoutRightsIs404Not403(): void
    {

        $this->expectExceptionApi(404, fn (): mixed => $this->service->getCanvasContext(self::CANVAS, self::STRANGER));
    }

    public function testAnonymousOnPrivateCanvasIs404(): void
    {
        $this->expectExceptionApi(404, fn (): mixed => $this->service->getCanvasContext(self::CANVAS, null));
    }

    public function testOwnerGetsOwnerRole(): void
    {
        $ctx = $this->service->getCanvasContext(self::CANVAS, self::OWNER);

        $this->assertSame('owner', $ctx['role']);
        $this->assertSame(self::CANVAS, $ctx['canvas']['id']);
    }

    public function testInvitedEditorGetsEditorRole(): void
    {
        $this->canvases->grant(self::CANVAS, self::INVITED, 'editor');

        $this->assertSame('editor', $this->service->getCanvasContext(self::CANVAS, self::INVITED)['role']);
    }

    public function testPublicLinkGivesViewerRoleToStranger(): void
    {
        $this->canvases->add([
            'id' => 'canvas-public',
            'owner_id' => self::OWNER,
            'access_level' => 'public',
        ]);

        $ctx = $this->service->getCanvasContext('canvas-public', self::STRANGER);

        $this->assertSame('viewer', $ctx['role']);
    }

    public function testInviteBeatsPublicLink(): void
    {
        $this->canvases->add([
            'id' => 'canvas-public',
            'owner_id' => self::OWNER,
            'access_level' => 'public',
        ]);
        $this->canvases->grant('canvas-public', self::INVITED, 'editor');

        $this->assertSame('editor', $this->service->getCanvasContext('canvas-public', self::INVITED)['role']);
    }

    public function testOwnerBeatsInvite(): void
    {

        $this->canvases->grant(self::CANVAS, self::OWNER, 'viewer');

        $this->assertSame('owner', $this->service->getCanvasContext(self::CANVAS, self::OWNER)['role']);
    }


    public function testViewerCannotEditCanvas(): void
    {
        $this->canvases->grant(self::CANVAS, self::INVITED, 'viewer');
        $this->expectExceptionApi(403, fn (): mixed => $this->service->requireCanvasEdit(self::CANVAS, self::INVITED));
    }

    public function testEditorCanEditCanvas(): void
    {
        $this->canvases->grant(self::CANVAS, self::INVITED, 'editor');

        $this->assertSame('editor', $this->service->requireCanvasEdit(self::CANVAS, self::INVITED)['role']);
    }

    public function testEditorCannotManageCanvas(): void
    {

        $this->canvases->grant(self::CANVAS, self::INVITED, 'editor');
        $this->expectExceptionApi(403, fn (): mixed => $this->service->requireCanvasManage(self::CANVAS, self::INVITED));
    }

    public function testOwnerCanManageCanvas(): void
    {
        $this->assertSame('owner', $this->service->requireCanvasManage(self::CANVAS, self::OWNER)['role']);
    }

    public function testStrangerEditAttemptIs404Not403(): void
    {

        $this->expectExceptionApi(404, fn (): mixed => $this->service->requireCanvasEdit(self::CANVAS, self::STRANGER));
    }


    public function testMissingNoteIs404(): void
    {
        $this->expectExceptionApi(404, fn (): mixed => $this->service->getNoteContext('no-such', self::OWNER));
    }

    public function testNoteOnMissingCanvasIs404(): void
    {

        $this->notes->add([
            'id' => 'orphan-note',
            'canvas_id' => 'no-such-canvas',
            'author_id' => self::OWNER,
        ]);

        $this->expectExceptionApi(404, fn (): mixed => $this->service->getNoteContext('orphan-note', self::OWNER));
    }

    public function testAuthorWithViewerRoleSeesButCannotEditOwnNote(): void
    {


        $this->canvases->grant(self::CANVAS, self::INVITED, 'viewer');
        $ctx = $this->service->getNoteContext(self::NOTE, self::INVITED);

        $this->assertTrue($ctx['effectiveView']);
        $this->assertFalse($ctx['effectiveEdit']);
        $this->assertTrue($ctx['isAuthor']);
        $this->expectExceptionApi(403, fn (): mixed => $this->service->requireNoteEdit(self::NOTE, self::INVITED));
    }

    public function testAuthorWithEditorRoleEditsOwnNote(): void
    {

        $this->canvases->grant(self::CANVAS, self::INVITED, 'editor');
        $ctx = $this->service->requireNoteEdit(self::NOTE, self::INVITED);

        $this->assertTrue($ctx['effectiveEdit']);
        $this->assertTrue($ctx['isAuthor']);
    }

    public function testAuthorWhoLeftCanvasIs404OnOwnNote(): void
    {


        $this->expectExceptionApi(404, fn (): mixed => $this->service->getNoteContext(self::NOTE, self::INVITED));
    }

    public function testStrangerCannotSeePrivateNote(): void
    {
        $this->expectExceptionApi(404, fn (): mixed => $this->service->getNoteContext(self::NOTE, self::STRANGER));
    }

    public function testCanvasViewerSeesNoteButCannotEditIt(): void
    {


        $this->canvases->grant(self::CANVAS, self::STRANGER, 'viewer');
        $ctx = $this->service->getNoteContext(self::NOTE, self::STRANGER);

        $this->assertTrue($ctx['effectiveView']);
        $this->assertFalse($ctx['effectiveEdit']);
        $this->expectExceptionApi(403, fn (): mixed => $this->service->requireNoteEdit(self::NOTE, self::STRANGER));
    }

    public function testStrangerOnPrivateCanvasIs404OnNote(): void
    {

        $this->expectExceptionApi(404, fn (): mixed => $this->service->getNoteContext(self::NOTE, self::STRANGER));
    }

    public function testCanvasEditorEditsOthersNote(): void
    {

        $ctx = $this->service->requireNoteEdit(self::NOTE, self::OWNER);

        $this->assertTrue($ctx['effectiveEdit']);
    }


    public function testPrivateNoteIs404ForCanvasEditor(): void
    {

        $this->addPrivateNote('note-private');
        $this->canvases->grant(self::CANVAS, self::STRANGER, 'editor');

        $this->expectExceptionApi(404, fn (): mixed => $this->service->getNoteContext('note-private', self::STRANGER));
    }

    public function testPrivateNoteVisibleToCanvasOwner(): void
    {

        $this->addPrivateNote('note-private');

        $ctx = $this->service->getNoteContext('note-private', self::OWNER);

        $this->assertTrue($ctx['effectiveView']);
        $this->assertTrue($ctx['effectiveEdit']);
    }

    public function testPrivateNoteOnPublicCanvasHiddenFromAnonymous(): void
    {

        $this->canvases->add([
            'id' => 'canvas-public',
            'owner_id' => self::OWNER,
            'access_level' => 'public',
        ]);
        $this->notes->add([
            'id' => 'note-private',
            'canvas_id' => 'canvas-public',
            'author_id' => self::OWNER,
            'visibility' => 'private',
        ]);

        $this->expectExceptionApi(404, fn (): mixed => $this->service->getNoteContext('note-private', null));
    }

    public function testAuthorKeepsViewOfOwnPrivateNote(): void
    {
        $this->addPrivateNote('note-private');
        $this->canvases->grant(self::CANVAS, self::INVITED, 'viewer');

        $ctx = $this->service->getNoteContext('note-private', self::INVITED);

        $this->assertTrue($ctx['isAuthor']);
        $this->assertTrue($ctx['effectiveView']);
    }

    public function testAuthorWhoLeftCanvasIs404OnOwnPrivateNote(): void
    {
        $this->addPrivateNote('note-private');

        $this->expectExceptionApi(404, fn (): mixed => $this->service->getNoteContext('note-private', self::INVITED));
    }


    public function testCanvasViewerCannotManageNote(): void
    {
        $this->canvases->grant(self::CANVAS, self::STRANGER, 'viewer');
        $ctx = $this->service->getNoteContext(self::NOTE, self::STRANGER);
        $this->assertTrue($ctx['effectiveView']);

        $this->expectExceptionApi(403, fn (): mixed => $this->service->requireNoteManage(self::NOTE, self::STRANGER));
    }

    public function testAuthorCanManageOwnNote(): void
    {
        $this->canvases->grant(self::CANVAS, self::INVITED, 'viewer');
        $ctx = $this->service->requireNoteManage(self::NOTE, self::INVITED);

        $this->assertTrue($ctx['isAuthor']);
    }

    public function testCanvasEditorCanManageNote(): void
    {
        $this->assertSame(
            self::CANVAS,
            $this->service->requireNoteManage(self::NOTE, self::OWNER)['note']['canvas_id'],
        );
    }


    public function testCanvasOwnerCanManageNoteVisibility(): void
    {
        $ctx = $this->service->requireNoteVisibilityManage(self::NOTE, self::OWNER);

        $this->assertSame('owner', $ctx['role']);
    }

    public function testNoteAuthorCanManageNoteVisibility(): void
    {
        $this->canvases->grant(self::CANVAS, self::INVITED, 'viewer');
        $ctx = $this->service->requireNoteVisibilityManage(self::NOTE, self::INVITED);

        $this->assertTrue($ctx['isAuthor']);
    }

    public function testCanvasEditorCannotManageNoteVisibility(): void
    {


        $this->canvases->grant(self::CANVAS, self::STRANGER, 'editor');

        $this->expectExceptionApi(403, fn (): mixed => $this->service->requireNoteVisibilityManage(self::NOTE, self::STRANGER));
    }

    public function testStrangerNoteVisibilityManageIs404(): void
    {

        $this->expectExceptionApi(404, fn (): mixed => $this->service->requireNoteVisibilityManage(self::NOTE, self::STRANGER));
    }


    public function testDescribeNoteRolePrefersCanvasRole(): void
    {
        $this->assertSame('owner', $this->service->describeNoteRole($this->roleCtx('owner', false, true, false)));
        $this->assertSame('editor', $this->service->describeNoteRole($this->roleCtx('editor', true, true, false)));
    }

    public function testDescribeNoteRoleFallsBackToAuthor(): void
    {
        $this->assertSame('author', $this->service->describeNoteRole($this->roleCtx('viewer', true, true, true)));
    }

    public function testDescribeNoteRoleFallsBackToViewer(): void
    {
        $this->assertSame('viewer', $this->service->describeNoteRole($this->roleCtx('viewer', false, true, false)));
    }


    public function testAssertVerifiedPassesForVerifiedUser(): void
    {
        $this->users->add($this->user('verified-user', verified: true));

        $this->service->assertVerified('verified-user');
        $this->addToAssertionCount(1);
    }

    public function testAssertVerifiedRejectsUnverified(): void
    {
        $this->users->add($this->user('unverified-user', verified: false));

        $e = $this->expectExceptionApi(403, fn (): mixed => $this->service->assertVerified('unverified-user'));
        $this->assertSame('EMAIL_NOT_VERIFIED', $e->errorCode());
    }

    public function testAssertVerifiedRejectsMissingUser(): void
    {
        $e = $this->expectExceptionApi(403, fn (): mixed => $this->service->assertVerified('ghost-user'));
        $this->assertSame('EMAIL_NOT_VERIFIED', $e->errorCode());
    }


    private function addPrivateNote(string $id): void
    {
        $this->notes->add([
            'id' => $id,
            'canvas_id' => self::CANVAS,
            'author_id' => self::INVITED,
            'visibility' => 'private',
        ]);
    }

    /** @param callable(): mixed $fn */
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

    /** @return array{role: string, effectiveEdit: bool, effectiveView: bool, isAuthor: bool} */
    private function roleCtx(
        string $role,
        bool $effectiveEdit,
        bool $effectiveView,
        bool $isAuthor,
    ): array {
        return [
            'role' => $role,
            'effectiveEdit' => $effectiveEdit,
            'effectiveView' => $effectiveView,
            'isAuthor' => $isAuthor,
        ];
    }

    private function user(string $id, bool $verified): User
    {
        return new User(
            id: $id,
            email: $id . '@example.local',
            displayName: 'Test ' . $id,
            passwordHash: null,
            avatarAttachmentId: null,
            emailVerifiedAt: $verified ? new DateTimeImmutable('2026-01-01T00:00:00+00:00') : null,
            createdAt: new DateTimeImmutable('2026-01-01T00:00:00+00:00'),
        );
    }
}
