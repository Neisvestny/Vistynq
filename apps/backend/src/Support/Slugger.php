<?php

declare(strict_types=1);

namespace Vistynq\Support;

final class Slugger
{
    private const BYTES = 8;

    public static function generate(): string
    {
        return bin2hex(random_bytes(self::BYTES));
    }
}
