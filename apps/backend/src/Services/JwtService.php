<?php

declare(strict_types=1);

namespace Vistynq\Services;

use DomainException;
use Firebase\JWT\ExpiredException;
use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use Firebase\JWT\SignatureInvalidException;
use UnexpectedValueException;
use Vistynq\Config\Config;
use Vistynq\Support\ApiException;

final class JwtService
{
    public function __construct(private readonly Config $config)
    {
    }

    public function sign(string $userId, string $email): string
    {
        $now = time();

        return JWT::encode(
            [
                'sub' => $userId,
                'email' => $email,
                'iat' => $now,
                'exp' => $now + $this->config->accessTtl(),
            ],
            $this->config->jwtSecret(),
            'HS256',
        );
    }

    /**
     * @return array{sub: string, email: string}
     * @throws ApiException 401 UNAUTHORIZED / TOKEN_EXPIRED
     */
    public function verify(string $token): array
    {
        try {
            $claims = JWT::decode($token, new Key($this->config->jwtSecret(), 'HS256'));
        } catch (ExpiredException) {
            throw ApiException::unauthorized('TOKEN_EXPIRED', 'Токен истёк');
        } catch (SignatureInvalidException | DomainException | UnexpectedValueException) {
            throw ApiException::unauthorized('UNAUTHORIZED', 'Некорректный токен');
        }


        $sub = $claims->sub ?? null;
        $email = $claims->email ?? null;
        if (!is_string($sub) || !is_string($email)) {
            throw ApiException::unauthorized('UNAUTHORIZED', 'Некорректный токен');
        }

        return ['sub' => $sub, 'email' => $email];
    }
}
