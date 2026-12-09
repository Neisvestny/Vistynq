<?php

declare(strict_types=1);

use Vistynq\Controllers\AuthController;
use Vistynq\Http\Request;

final class AuthFlowTest extends IntegrationTestCase
{
    private AuthController $auth;
    private string $email;
    private string $password = 'secret-pass-123';

    protected function setUp(): void
    {
        parent::setUp();

        $this->auth = $this->container->get(AuthController::class);
        $this->email = sprintf('r15-auth-%s@example.local', bin2hex(random_bytes(6)));
    }


    public function testRegisterLoginRefreshLogoutFlow(): void
    {

        $register = $this->auth->register($this->jsonRequest([
            'email' => $this->email,
            'password' => $this->password,
            'displayName' => 'R15 Test',
        ]));
        $this->assertSame(201, $register->status());
        $this->assertSame(['ok' => true], $this->json($register));

        $userId = $this->userIdByEmail($this->email);
        $this->assertNotNull($userId, 'юзер должен быть создан в БД');
        $this->trackUserId($userId);


        $e = $this->assertApiStatus(403, fn (): mixed => $this->auth->login($this->jsonRequest([
            'email' => $this->email,
            'password' => $this->password,
        ])), 'login до verify');
        $this->assertSame('EMAIL_NOT_VERIFIED', $e->errorCode());


        $this->verifyEmailViaMailpit();


        $login = $this->auth->login($this->jsonRequest([
            'email' => $this->email,
            'password' => $this->password,
        ]));
        $this->assertSame(200, $login->status());

        $loginBody = $this->json($login);
        $this->assertSame($userId, $loginBody['user']['id']);
        $this->assertNotSame('', $loginBody['accessToken']);
        $this->assertSame($this->config->accessTtl(), $loginBody['accessTokenExpiresIn']);


        $claims = $this->jwt->verify($loginBody['accessToken']);
        $this->assertSame($userId, $claims['sub']);

        $cookieHeader = $login->headers()['Set-Cookie'] ?? null;
        $this->assertIsString($cookieHeader, 'login обязан ставить refresh-куку');
        $this->assertStringContainsString('vistynq_refresh=', $cookieHeader);
        $this->assertStringContainsString('HttpOnly', $cookieHeader);
        $this->assertStringContainsString('Path=/api/v1/auth/refresh', $cookieHeader);
        $this->assertStringContainsString('SameSite=Lax', $cookieHeader);

        $rawCookie = $this->refreshCookieValue($cookieHeader);
        $this->assertNotSame('', $rawCookie);


        $refresh = $this->auth->refresh($this->cookieRequest($rawCookie));
        $this->assertSame(200, $refresh->status());

        $refreshBody = $this->json($refresh);
        $this->assertSame($userId, $refreshBody['user']['id']);
        $this->assertNotSame('', $refreshBody['accessToken']);

        $rotatedCookie = $refresh->headers()['Set-Cookie'] ?? null;
        $this->assertIsString($rotatedCookie, 'refresh обязан ротировать куку');
        $newRaw = $this->refreshCookieValue($rotatedCookie);
        $this->assertNotSame('', $newRaw);
        $this->assertNotSame($rawCookie, $newRaw, 'refresh должен выдавать новый токен');


        $reuse = $this->assertApiStatus(401, fn (): mixed => $this->auth->refresh($this->cookieRequest($rawCookie)));


        $logout = $this->auth->logout($this->cookieRequest($newRaw));
        $this->assertSame(200, $logout->status());
        $this->assertSame(['ok' => true], $this->json($logout));

        $clearCookie = $logout->headers()['Set-Cookie'] ?? null;
        $this->assertIsString($clearCookie, 'logout обязан очистить куку');
        $this->assertStringContainsString('vistynq_refresh=;', $clearCookie);
        $this->assertStringContainsString('Max-Age=0', $clearCookie);


        $this->assertApiStatus(
            401,
            fn (): mixed => $this->auth->refresh($this->cookieRequest($newRaw)),
            'refresh после logout',
        );
    }


    public function testRegisterAndLoginTerminatePreviousSession(): void
    {
        $old = $this->users->findById($this->createUser(true));
        $another = $this->users->findById($this->createUser(true));
        $this->assertNotNull($old);
        $this->assertNotNull($another);

        $oldLogin = $this->auth->login($this->jsonRequest([
            'email' => $old->email,
            'password' => 'test-pass123',
        ]));
        $this->assertSame(200, $oldLogin->status());
        $oldCookie = $this->refreshCookieValue((string) ($oldLogin->headers()['Set-Cookie'] ?? ''));
        $this->assertNotSame('', $oldCookie);


        $newEmail = sprintf('r15-inherit-%s@example.local', bin2hex(random_bytes(6)));
        $register = $this->auth->register($this->jsonRequestWithCookie([
            'email' => $newEmail,
            'password' => $this->password,
            'displayName' => 'Inherit Test',
        ], $oldCookie));
        $this->assertSame(201, $register->status());
        $clearCookie = (string) ($register->headers()['Set-Cookie'] ?? '');
        $this->assertStringContainsString('vistynq_refresh=;', $clearCookie);
        $this->assertStringContainsString('Max-Age=0', $clearCookie);
        $this->assertApiStatus(
            401,
            fn (): mixed => $this->auth->refresh($this->cookieRequest($oldCookie)),
            'refresh старой кукой после register',
        );

        $newUserId = $this->userIdByEmail($newEmail);
        $this->assertNotNull($newUserId);
        $this->trackUserId($newUserId);


        $anotherLogin = $this->auth->login($this->jsonRequestWithCookie([
            'email' => $another->email,
            'password' => 'test-pass123',
        ], $oldCookie));
        $this->assertSame(200, $anotherLogin->status());
        $newCookie = $this->refreshCookieValue((string) ($anotherLogin->headers()['Set-Cookie'] ?? ''));
        $this->assertNotSame('', $newCookie);
        $this->assertNotSame($oldCookie, $newCookie);

        $refreshed = $this->auth->refresh($this->cookieRequest($newCookie));
        $this->assertSame(200, $refreshed->status());
        $this->assertSame($another->id, $this->json($refreshed)['user']['id']);
    }

    public function testMeReturnsUserWithValidAccessToken(): void
    {
        $this->registerUser();
        $token = $this->loginAndGetToken();


        $claims = $this->jwt->verify($token);
        $me = $this->auth->me($this->request(
            'GET',
            '/api/v1/auth/me',
            [],
            null,
            [],
            ['authorization' => 'Bearer ' . $token],
            $claims['sub'],
        ));

        $this->assertSame(200, $me->status());
        $body = $this->json($me);
        $this->assertSame($this->email, $body['email']);
        $this->assertArrayNotHasKey('passwordHash', $body, 'хеш пароля не должен утекать');
        $this->assertArrayNotHasKey('password_hash', $body);
    }

    public function testLoginWithoutEmailVerificationIs403(): void
    {

        $this->auth->register($this->jsonRequest([
            'email' => $this->email,
            'password' => $this->password,
            'displayName' => 'R15 Test',
        ]));

        $e = $this->assertApiStatus(403, fn (): mixed => $this->auth->login($this->jsonRequest([
            'email' => $this->email,
            'password' => $this->password,
        ])), 'login без verify');

        $this->assertSame('EMAIL_NOT_VERIFIED', $e->errorCode());
    }


    public function testDuplicateRegisterIs409(): void
    {
        $this->registerUser();

        $this->assertApiStatus(
            409,
            fn (): mixed => $this->auth->register($this->jsonRequest([
                'email' => $this->email,
                'password' => $this->password,
                'displayName' => 'Дубль',
            ])),
            'повторная регистрация',
        );
    }

    public function testRegisterWithInvalidPayloadIs422(): void
    {
        $this->assertApiStatus(
            422,
            fn (): mixed => $this->auth->register($this->jsonRequest([
                'email' => 'не-почта',
                'password' => 'short',
                'displayName' => '',
            ])),
            'register без валидации полей',
        );


        $this->assertNull($this->userIdByEmail($this->email));
    }

    public function testLoginWithWrongPasswordIs401(): void
    {
        $this->registerUser();

        $this->assertApiStatus(
            401,
            fn (): mixed => $this->auth->login($this->jsonRequest([
                'email' => $this->email,
                'password' => 'wrong-password',
            ])),
            'неверный пароль',
        );
    }

    public function testLoginWithUnknownEmailIs401(): void
    {
        $this->assertApiStatus(
            401,
            fn (): mixed => $this->auth->login($this->jsonRequest([
                'email' => $this->email,
                'password' => $this->password,
            ])),
            'несуществующий email',
        );
    }

    public function testRefreshWithoutCookieIs401(): void
    {
        $this->assertApiStatus(
            401,
            fn (): mixed => $this->auth->refresh($this->cookieRequest('')),
            'refresh без куки',
        );
    }

    public function testRefreshWithGarbageCookieIs401(): void
    {
        $this->assertApiStatus(
            401,
            fn (): mixed => $this->auth->refresh($this->cookieRequest('not-a-real-token')),
            'refresh с мусорной кукой',
        );
    }

    public function testLogoutWithoutCookieStillSucceeds(): void
    {

        $response = $this->auth->logout($this->cookieRequest(''));

        $this->assertSame(200, $response->status());
        $this->assertStringContainsString('vistynq_refresh=;', $response->headers()['Set-Cookie'] ?? '');
    }


    private function registerUser(): void
    {
        $response = $this->auth->register($this->jsonRequest([
            'email' => $this->email,
            'password' => $this->password,
            'displayName' => 'R15 Test',
        ]));
        $this->assertSame(201, $response->status());

        $userId = $this->userIdByEmail($this->email);
        $this->assertNotNull($userId);
        $this->trackUserId($userId);


        $this->verifyEmailViaMailpit();
    }


    private function verifyEmailViaMailpit(): void
    {
        $token = $this->fetchVerifyTokenFromMailpit($this->email);

        $response = $this->auth->verifyEmail($this->request(
            'POST',
            '/api/v1/auth/verify-email',
            [],
            ['token' => $token],
        ));

        $this->assertSame(200, $response->status());
        $this->assertSame(['ok' => true], $this->json($response));
    }

    private function loginAndGetToken(): string
    {
        $response = $this->auth->login($this->jsonRequest([
            'email' => $this->email,
            'password' => $this->password,
        ]));
        $this->assertSame(200, $response->status());

        return (string) $this->json($response)['accessToken'];
    }

    /** @param array<string, mixed> $json */
    private function jsonRequest(array $json): Request
    {
        return $this->request('POST', '/api/v1/auth/register', [], $json);
    }

    /** @param array<string, mixed> $json */
    private function jsonRequestWithCookie(array $json, string $rawCookie): Request
    {
        return $this->request(
            'POST',
            '/api/v1/auth/register',
            [],
            $json,
            [],
            [],
            null,
            ['vistynq_refresh' => $rawCookie],
        );
    }

    private function cookieRequest(string $rawCookie): Request
    {
        $cookies = $rawCookie === '' ? [] : ['vistynq_refresh' => $rawCookie];

        return $this->request('POST', '/api/v1/auth/refresh', [], null, [], [], null, $cookies);
    }


    private function refreshCookieValue(string $setCookie): string
    {
        $pair = explode(';', $setCookie, 2)[0];
        [$name, $value] = array_pad(explode('=', $pair, 2), 2, '');

        return $name === 'vistynq_refresh' ? trim($value) : '';
    }
}
