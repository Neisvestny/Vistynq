<?php

declare(strict_types=1);

namespace Vistynq\Controllers;

use Vistynq\Http\Request;
use Vistynq\Http\Response;
use Vistynq\Support\ApiException;

final class DocsController
{
    public function ui(Request $request): Response
    {
        $html = <<<'HTML'
            <!DOCTYPE html>
            <html lang="ru">
            <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>Vistynq API — Swagger UI</title>
            <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css">
            </head>
            <body>
            <div id="swagger-ui"></div>
            <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js" crossorigin></script>
            <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-standalone-preset.js" crossorigin></script>
            <script>
            window.ui = SwaggerUIBundle({
              url: '/api/v1/docs/openapi.yaml',
              dom_id: '#swagger-ui',
              deepLinking: true,
              docExpansion: 'list',
              tryItOutEnabled: true,
              presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
              layout: 'StandaloneLayout'
            });
            </script>
            </body>
            </html>
            HTML;

        return new Response(200, ['Content-Type' => 'text/html; charset=utf-8'], $html);
    }

    public function spec(Request $request): Response
    {
        $path = dirname(__DIR__, 4) . '/docs/openapi.yaml';

        $content = @file_get_contents($path);
        if ($content === false) {
            throw ApiException::notFound('openapi.yaml не найден');
        }

        return new Response(
            200,
            [
                'Content-Type' => 'application/yaml; charset=utf-8',
                'Cache-Control' => 'no-cache',
            ],
            $content,
        );
    }
}
