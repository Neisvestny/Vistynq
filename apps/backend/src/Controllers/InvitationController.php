<?php

declare(strict_types=1);

namespace Vistynq\Controllers;

use Vistynq\Http\Request;
use Vistynq\Http\Response;
use Vistynq\Middleware\AuthMiddleware;
use Vistynq\Services\InvitationService;

/**
 * Мои приглашения (docs/api.md §Доступ, R16): список и решение по инвайту.
 */
final class InvitationController
{
    public function __construct(private readonly InvitationService $invitations)
    {
    }

    public function index(Request $request): Response
    {
        return Response::json($this->invitations->listForUser(AuthMiddleware::userId($request)));
    }

    public function accept(Request $request): Response
    {
        return Response::json($this->invitations->acceptForUser(
            (string) $request->routeParam('id'),
            AuthMiddleware::userId($request),
        ));
    }

    public function decline(Request $request): Response
    {
        $this->invitations->declineForUser(
            (string) $request->routeParam('id'),
            AuthMiddleware::userId($request),
        );

        return Response::noContent();
    }
}
