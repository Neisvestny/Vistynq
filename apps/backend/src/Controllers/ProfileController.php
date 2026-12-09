<?php

declare(strict_types=1);

namespace Vistynq\Controllers;

use Vistynq\Http\Request;
use Vistynq\Http\Response;
use Vistynq\Middleware\AuthMiddleware;
use Vistynq\Services\AuthService;
use Vistynq\Services\AvatarService;
use Vistynq\Services\UserPresenter;
use Vistynq\Support\ApiException;
use Vistynq\Support\Validator;

final class ProfileController
{
    public function __construct(
        private readonly AuthService $auth,
        private readonly AvatarService $avatars,
        private readonly UserPresenter $presenter,
    ) {
    }

    public function update(Request $request): Response
    {
        $data = $request->json();
        $userId = AuthMiddleware::userId($request);



        foreach (['displayName', 'email'] as $field) {
            if (array_key_exists($field, $data) && ($data[$field] === '' || $data[$field] === null)) {
                throw ApiException::validation([$field => ['обязательное поле']]);
            }
        }

        Validator::assert($data, [
            'displayName' => 'string|minLength:1|maxLength:100',
            'email' => 'email',
        ]);

        $user = $this->auth->updateProfile(
            $userId,
            isset($data['displayName']) ? (string) $data['displayName'] : null,
            isset($data['email']) ? (string) $data['email'] : null,
        );

        return Response::json($this->presenter->present($user));
    }

    public function uploadAvatar(Request $request): Response
    {
        return Response::json(
            ['avatarUrl' => $this->avatars->upload(
                AuthMiddleware::userId($request),
                $request->multipartFile('file'),
            )],
            201,
        );
    }

    public function deleteAvatar(Request $request): Response
    {
        $this->avatars->delete(AuthMiddleware::userId($request));

        return Response::noContent();
    }
}
