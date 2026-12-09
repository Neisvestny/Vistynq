<?php

declare(strict_types=1);

namespace Vistynq\Middleware;

use Vistynq\Http\Request;
use Vistynq\Http\Response;
use Vistynq\Support\RequestContext;

final class RequestIdMiddleware implements MiddlewareInterface
{
    private const MAX_LENGTH = 128;

    public function __construct(private readonly RequestContext $context)
    {
    }

    public function process(Request $request, callable $next): Response
    {
        $incoming = $request->header('X-Request-Id');
        $requestId = $this->isAcceptable($incoming) ? (string) $incoming : self::generate();
        $this->context->setRequestId($requestId);

        return $next($request->withAttributes(['requestId' => $requestId]))
            ->withHeaders(['X-Request-Id' => $requestId]);
    }

    private function isAcceptable(?string $value): bool
    {
        if ($value === null || $value === '' || strlen($value) > self::MAX_LENGTH) {
            return false;
        }


        return preg_match('/^[A-Za-z0-9._:-]+$/', $value) === 1;
    }

    private static function generate(): string
    {
        $bytes = random_bytes(16);
        $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
        $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);

        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
    }
}
