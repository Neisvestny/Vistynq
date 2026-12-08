<?php

declare(strict_types=1);

namespace Vistynq\Tests\Unit;

use PHPUnit\Framework\TestCase;
use Vistynq\Config\Config;
use Vistynq\Controllers\DocsController;
use Vistynq\Http\Request;
use Vistynq\Http\Router;
use Vistynq\Support\ApiException;
use Vistynq\Support\Container;
use Vistynq\Support\ContainerFactory;

final class DocsControllerTest extends TestCase
{
    private ?string $previousAppEnv = null;
    private bool $hadAppEnv = false;

    protected function tearDown(): void
    {
        if ($this->hadAppEnv) {
            putenv('APP_ENV=' . (string) $this->previousAppEnv);
        } else {
            putenv('APP_ENV');
        }

        $this->hadAppEnv = false;
        $this->previousAppEnv = null;
    }

    public function testUiRendersSwaggerUiPage(): void
    {
        $response = (new DocsController())->ui($this->request('/api/v1/docs'));

        $this->assertSame(200, $response->status());
        $this->assertSame('text/html; charset=utf-8', $response->headers()['Content-Type']);
        $this->assertStringContainsString('swagger-ui', $response->body());
        $this->assertStringContainsString("url: '/api/v1/docs/openapi.yaml'", $response->body());
    }

    public function testSpecServesOpenApiDocument(): void
    {
        $response = (new DocsController())->spec($this->request('/api/v1/docs/openapi.yaml'));

        $this->assertSame(200, $response->status());
        $this->assertSame('application/yaml; charset=utf-8', $response->headers()['Content-Type']);
        $this->assertStringContainsString('openapi: 3.1.0', $response->body());
    }

    public function testRoutesAreRegisteredInDev(): void
    {
        $router = $this->router('dev');

        $this->assertNotNull($router->match($this->request('/api/v1/docs')));
        $this->assertNotNull($router->match($this->request('/api/v1/docs/openapi.yaml')));
    }

    public function testRoutesAreAbsentInProd(): void
    {
        $router = $this->router('prod');
        $docs = $this->request('/api/v1/docs');
        $spec = $this->request('/api/v1/docs/openapi.yaml');

        $this->assertApiStatus(404, static fn () => $router->match($docs));
        $this->assertApiStatus(404, static fn () => $router->match($spec));
    }

    private function router(string $appEnv): Router
    {
        $current = getenv('APP_ENV');
        $this->hadAppEnv = $current !== false;
        $this->previousAppEnv = $current === false ? null : (string) $current;
        putenv('APP_ENV=' . $appEnv);

        $container = new Container();
        ContainerFactory::configure($container, new Config());

        return $container->get(Router::class);
    }

    private function request(string $path): Request
    {
        return new Request('GET', $path, [], [], '', []);
    }

    private function assertApiStatus(int $expectedStatus, callable $fn): void
    {
        try {
            $fn();
        } catch (ApiException $e) {
            $this->assertSame($expectedStatus, $e->httpStatus(), $e->getMessage());

            return;
        }

        $this->fail(sprintf('ожидалась ApiException с HTTP %d', $expectedStatus));
    }
}
