<?php

declare(strict_types=1);

namespace Vistynq\Support;

use PDO;
use Throwable;
use Vistynq\Config\Config;

final class Database
{
    private ?PDO $pdo = null;

    public function __construct(
        private readonly Config $config,
        private readonly Logger $logger,
    ) {
    }

    public function pdo(): PDO
    {
        return $this->pdo ??= new PDO(
            $this->config->dbDsn(),
            $this->config->dbUser(),
            $this->config->dbPass(),
            [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_TIMEOUT => 3,
            ],
        );
    }

    /**
     * @template T
     * @param callable(): T $fn
     * @return T
     */
    public function transaction(callable $fn): mixed
    {
        $pdo = $this->pdo();
        if ($pdo->inTransaction()) {
            return $fn();
        }

        $pdo->beginTransaction();
        try {
            $result = $fn();
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        return $result;
    }

    /** @return string|null null — */
    public function ping(int $timeoutSeconds): ?string
    {
        if (!in_array('pgsql', PDO::getAvailableDrivers(), true)) {
            $this->logger->error('healthz: pdo_pgsql extension is not loaded');

            return 'pdo_pgsql_missing';
        }

        try {


            $pdo = new PDO(
                $this->config->dbDsn(),
                $this->config->dbUser(),
                $this->config->dbPass(),
                [
                    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_TIMEOUT => $timeoutSeconds,
                ],
            );
            $pdo->query('SELECT 1');
        } catch (Throwable $e) {
            $this->logger->error('healthz: database check failed', [
                'exception' => $e::class,
                'error' => $e->getMessage(),
            ]);

            return 'database_unreachable';
        }

        return null;
    }
}
