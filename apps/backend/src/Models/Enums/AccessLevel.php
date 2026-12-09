<?php

declare(strict_types=1);

namespace Vistynq\Models\Enums;

enum AccessLevel: string
{
    case Private = 'private';
    case Public = 'public';
}
