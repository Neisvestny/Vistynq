<?php

declare(strict_types=1);

namespace Vistynq\Services;

use Vistynq\Models\User;

final class UserPresenter
{
    public function __construct(private readonly AvatarService $avatars)
    {
    }

    /** @return array<string, mixed> */
    public function present(User $user): array
    {
        return $user->toArray($this->avatars->urlForUser($user));
    }
}
