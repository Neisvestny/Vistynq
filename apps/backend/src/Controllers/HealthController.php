<?php

declare(strict_types=1);

namespace Vistynq\Controllers;

use Vistynq\Http\Request;
use Vistynq\Http\Response;
use Vistynq\Support\Database;

final class HealthController
{
    public function __construct(private readonly Database $db)
    {
    }

    public function check(Request $request): Response
    {
        $reason = $this->db->ping(2);
        if ($reason === null) {
            return Response::json(['status' => 'ok']);
        }

        return Response::json(['status' => 'unavailable', 'error' => 'database', 'reason' => $reason], 503);
    }
}
