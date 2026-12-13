<?php

declare(strict_types=1);

use PHPUnit\Framework\TestCase;
use Vistynq\Services\AttachmentUrlRewriter;

final class AttachmentUrlRewriterTest extends TestCase
{
    private const PATH = '/vistynq-media/canvases/c1/notes/n1/aaa.png';
    private const STALE = 'https://media.example.com' . self::PATH
        . '?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Date=20261206T135313Z&X-Amz-Signature=old';
    private const FRESH = 'https://media.example.com' . self::PATH
        . '?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Date=20261210T053841Z&X-Amz-Signature=new';

    private AttachmentUrlRewriter $rewriter;

    protected function setUp(): void
    {
        $this->rewriter = new AttachmentUrlRewriter();
    }

    public function testStaleImageUrlIsReplacedWithFresh(): void
    {
        $bodyMd = "Текст\n\n![aaa.png](" . self::STALE . ")\n";

        $result = $this->rewriter->rewrite($bodyMd, [['url' => self::FRESH]]);

        $this->assertSame("Текст\n\n![aaa.png](" . self::FRESH . ")\n", $result);
    }

    public function testEveryOccurrenceIsReplaced(): void
    {
        $bodyMd = '![aaa.png](' . self::STALE . ') и [ссылка](' . self::STALE . ")\n";

        $result = $this->rewriter->rewrite($bodyMd, [['url' => self::FRESH]]);

        $this->assertStringNotContainsString('Signature=old', $result);
        $this->assertSame(2, substr_count($result, 'Signature=new'));
    }

    public function testExternalAndRelativeLinksAreUntouched(): void
    {
        $bodyMd = '[сайт](https://example.com/page?a=1) и [файл](./local.png) и [якорь](#top)';

        $result = $this->rewriter->rewrite($bodyMd, [['url' => self::FRESH]]);

        $this->assertSame($bodyMd, $result);
    }

    public function testDeletedAttachmentUrlStaysAsIs(): void
    {
        $deleted = 'https://media.example.com/vistynq-media/canvases/c1/notes/n1/gone.png?Signature=x';
        $bodyMd = '[gone.png](' . $deleted . ')';

        $result = $this->rewriter->rewrite($bodyMd, [['url' => self::FRESH]]);

        $this->assertSame($bodyMd, $result);
    }

    public function testEmptyAttachmentsLeaveBodyUntouched(): void
    {
        $bodyMd = '![aaa.png](' . self::STALE . ')';

        $this->assertSame($bodyMd, $this->rewriter->rewrite($bodyMd, []));
    }

    public function testBodyWithoutLinksIsReturnedEarly(): void
    {
        $bodyMd = "Просто текст без ссылок\n";

        $this->assertSame($bodyMd, $this->rewriter->rewrite($bodyMd, [['url' => self::FRESH]]));
    }

    public function testAngleBracketsAndTitleArePreserved(): void
    {
        $bodyMd = '[картинка](<' . self::STALE . '> "подпись")';

        $result = $this->rewriter->rewrite($bodyMd, [['url' => self::FRESH]]);

        $this->assertSame('[картинка](<' . self::FRESH . '> "подпись")', $result);
    }

    public function testFreshUrlIsNotRewritten(): void
    {
        $bodyMd = '![aaa.png](' . self::FRESH . ')';

        $this->assertSame($bodyMd, $this->rewriter->rewrite($bodyMd, [['url' => self::FRESH]]));
    }

    public function testMultipleAttachmentsMatchByPath(): void
    {
        $otherPath = '/vistynq-media/canvases/c1/notes/n1/bbb.jpg';
        $freshOther = 'https://media.example.com' . $otherPath . '?Signature=new2';
        $staleOther = 'https://media.example.com' . $otherPath . '?Signature=old2';
        $bodyMd = '![aaa.png](' . self::STALE . ') и [bbb.jpg](' . $staleOther . ')';

        $result = $this->rewriter->rewrite($bodyMd, [
            ['url' => self::FRESH],
            ['url' => $freshOther],
        ]);

        $this->assertStringNotContainsString('Signature=old', $result);
        $this->assertStringContainsString($freshOther, $result);
    }

    public function testMalformedUrlInAttachmentsIsSkipped(): void
    {
        $bodyMd = '![aaa.png](' . self::STALE . ')';

        $result = $this->rewriter->rewrite($bodyMd, [['url' => ''], ['url' => null]]);

        $this->assertSame($bodyMd, $result);
    }
}
