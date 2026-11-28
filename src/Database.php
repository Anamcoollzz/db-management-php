<?php
declare(strict_types=1);

class Database
{
    private PDO $pdo;
    private string $host;
    private int $port;
    private string $user;

    public function __construct(string $host, int $port, string $user, string $password, ?string $database = null)
    {
        $this->host = $host;
        $this->port = $port;
        $this->user = $user;

        $dsn = "mysql:host={$host};port={$port};charset=utf8mb4";
        if ($database !== null && $database !== '') {
            $dsn .= ";dbname={$database}";
        }

        $options = [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_STRINGIFY_FETCHES => false,
        ];

        $this->pdo = new PDO($dsn, $user, $password, $options);
    }

    public function getPdo(): PDO
    {
        return $this->pdo;
    }

    /**
     * Quote a MySQL identifier (database, table, column) safely.
     */
    public static function quoteIdentifier(string $identifier): string
    {
        return '`' . str_replace('`', '``', $identifier) . '`';
    }

    /**
     * Switch active database.
     */
    public function useDatabase(string $database): void
    {
        $this->pdo->exec('USE ' . self::quoteIdentifier($database));
    }

    /**
     * Get server metadata and status.
     */
    public function getServerInfo(): array
    {
        $version = $this->pdo->query('SELECT VERSION() AS v')->fetchColumn();
        $charset = $this->pdo->query("SHOW VARIABLES LIKE 'character_set_server'")->fetch();
        $uptimeRow = $this->pdo->query("SHOW GLOBAL STATUS LIKE 'Uptime'")->fetch();
        $threadsRow = $this->pdo->query("SHOW GLOBAL STATUS LIKE 'Threads_connected'")->fetch();

        return [
            'version' => $version ?: 'Unknown',
            'host' => $this->host,
            'port' => $this->port,
            'user' => $this->user,
            'charset' => $charset['Value'] ?? 'utf8mb4',
            'uptime' => isset($uptimeRow['Value']) ? (int)$uptimeRow['Value'] : 0,
            'threads_connected' => isset($threadsRow['Value']) ? (int)$threadsRow['Value'] : 1,
        ];
    }

    /**
     * List all databases with table count and size.
     */
    public function getDatabases(): array
    {
        $sql = "
            SELECT
                s.SCHEMA_NAME AS name,
                s.DEFAULT_CHARACTER_SET_NAME AS charset,
                s.DEFAULT_COLLATION_NAME AS collation,
                COUNT(t.TABLE_NAME) AS table_count,
                COALESCE(SUM(t.DATA_LENGTH + t.INDEX_LENGTH), 0) AS size_bytes
            FROM information_schema.SCHEMATA s
            LEFT JOIN information_schema.TABLES t
                ON s.SCHEMA_NAME = t.TABLE_SCHEMA
            GROUP BY s.SCHEMA_NAME, s.DEFAULT_CHARACTER_SET_NAME, s.DEFAULT_COLLATION_NAME
            ORDER BY s.SCHEMA_NAME ASC
        ";
        return $this->pdo->query($sql)->fetchAll();
    }

    /**
     * List tables & views in a database with metadata.
     */
    public function getTables(string $database): array
    {
        $stmt = $this->pdo->prepare("
            SELECT
                TABLE_NAME AS name,
                TABLE_TYPE AS type,
                ENGINE AS engine,
                TABLE_ROWS AS row_count,
                DATA_LENGTH AS data_length,
                INDEX_LENGTH AS index_length,
                TABLE_COLLATION AS collation,
                CREATE_TIME AS create_time,
                TABLE_COMMENT AS comment
            FROM information_schema.TABLES
            WHERE TABLE_SCHEMA = :db
            ORDER BY TABLE_TYPE ASC, TABLE_NAME ASC
        ");
        $stmt->execute([':db' => $database]);
        return $stmt->fetchAll();
    }

    /**
     * Get column definitions for a table.
     */
    public function getColumns(string $database, string $table): array
    {
        $stmt = $this->pdo->prepare("
            SELECT
                COLUMN_NAME AS name,
                COLUMN_TYPE AS column_type,
                DATA_TYPE AS data_type,
                IS_NULLABLE AS is_nullable,
                COLUMN_KEY AS column_key,
                COLUMN_DEFAULT AS column_default,
                EXTRA AS extra,
                CHARACTER_MAXIMUM_LENGTH AS max_length,
                COLUMN_COMMENT AS comment
            FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = :db AND TABLE_NAME = :table
            ORDER BY ORDINAL_POSITION ASC
        ");
        $stmt->execute([':db' => $database, ':table' => $table]);
        return $stmt->fetchAll();
    }

    /**
     * Get indexes for a table.
     */
    public function getIndexes(string $database, string $table): array
    {
        $quoted = self::quoteIdentifier($database) . '.' . self::quoteIdentifier($table);
        return $this->pdo->query("SHOW INDEX FROM {$quoted}")->fetchAll();
    }

    /**
     * Get primary key column names for a table.
     */
    public function getPrimaryKeys(string $database, string $table): array
    {
        $stmt = $this->pdo->prepare("
            SELECT COLUMN_NAME
            FROM information_schema.KEY_COLUMN_USAGE
            WHERE TABLE_SCHEMA = :db
              AND TABLE_NAME = :table
              AND CONSTRAINT_NAME = 'PRIMARY'
            ORDER BY ORDINAL_POSITION ASC
        ");
        $stmt->execute([':db' => $database, ':table' => $table]);
        return $stmt->fetchAll(PDO::FETCH_COLUMN);
    }

    /**
     * Browse table rows with pagination, sorting, and optional search.
     */
    public function browseTable(
        string $database,
        string $table,
        int $page = 1,
        int $perPage = 25,
        ?string $sortCol = null,
        string $sortDir = 'ASC',
        ?string $search = null
    ): array {
        $quotedTable = self::quoteIdentifier($database) . '.' . self::quoteIdentifier($table);
        $columns = $this->getColumns($database, $table);
        $colNames = array_column($columns, 'name');

        $whereSql = '';
        $params = [];
        if ($search !== null && trim($search) !== '' && !empty($colNames)) {
            $likes = [];
            foreach ($colNames as $idx => $col) {
                $paramKey = ":search_{$idx}";
                $likes[] = 'CAST(' . self::quoteIdentifier($col) . " AS CHAR) LIKE {$paramKey}";
                $params[$paramKey] = '%' . $search . '%';
            }
            $whereSql = ' WHERE ' . implode(' OR ', $likes);
        }

        $countStmt = $this->pdo->prepare("SELECT COUNT(*) FROM {$quotedTable}{$whereSql}");
        $countStmt->execute($params);
        $totalRows = (int)$countStmt->fetchColumn();

        $orderSql = '';
        if ($sortCol !== null && in_array($sortCol, $colNames, true)) {
            $dir = strtoupper($sortDir) === 'DESC' ? 'DESC' : 'ASC';
            $orderSql = ' ORDER BY ' . self::quoteIdentifier($sortCol) . " {$dir}";
        }

        $offset = max(0, ($page - 1) * $perPage);
        $dataSql = "SELECT * FROM {$quotedTable}{$whereSql}{$orderSql} LIMIT {$perPage} OFFSET {$offset}";
        $dataStmt = $this->pdo->prepare($dataSql);
        $dataStmt->execute($params);
        $rows = $dataStmt->fetchAll();

        return [
            'columns' => $columns,
            'primary_keys' => $this->getPrimaryKeys($database, $table),
            'rows' => $rows,
            'total_rows' => $totalRows,
            'page' => $page,
            'per_page' => $perPage,
            'total_pages' => max(1, (int)ceil($totalRows / $perPage)),
        ];
    }

    /**
     * Execute arbitrary SQL query (supports single or multiple statements).
     */
    public function executeSql(string $sql, ?string $database = null): array
    {
        if ($database !== null && $database !== '') {
            $this->useDatabase($database);
        }

        $start = microtime(true);
        $statements = $this->splitSqlStatements($sql);
        $results = [];

        foreach ($statements as $stmtSql) {
            $trimmed = trim($stmtSql);
            if ($trimmed === '') {
                continue;
            }
            $t0 = microtime(true);
            $stmt = $this->pdo->query($trimmed);
            $elapsedMs = round((microtime(true) - $t0) * 1000, 2);

            $columnCount = $stmt->columnCount();
            if ($columnCount > 0) {
                $rows = $stmt->fetchAll();
                $columns = [];
                for ($i = 0; $i < $columnCount; $i++) {
                    $meta = $stmt->getColumnMeta($i);
                    $columns[] = $meta['name'] ?? "col_{$i}";
                }
                $results[] = [
                    'type' => 'resultset',
                    'sql' => $trimmed,
                    'columns' => $columns,
                    'rows' => $rows,
                    'row_count' => count($rows),
                    'time_ms' => $elapsedMs,
                ];
            } else {
                $results[] = [
                    'type' => 'affected',
                    'sql' => $trimmed,
                    'affected_rows' => $stmt->rowCount(),
                    'time_ms' => $elapsedMs,
                ];
            }
        }

        return [
            'results' => $results,
            'total_time_ms' => round((microtime(true) - $start) * 1000, 2),
        ];
    }

    /**
     * Split SQL string into individual statements while respecting quotes and comments.
     */
    private function splitSqlStatements(string $sql): array
    {
        $statements = [];
        $current = '';
        $inSingle = false;
        $inDouble = false;
        $inBacktick = false;
        $inLineComment = false;
        $inBlockComment = false;
        $len = strlen($sql);

        for ($i = 0; $i < $len; $i++) {
            $char = $sql[$i];
            $next = $i + 1 < $len ? $sql[$i + 1] : '';

            if ($inLineComment) {
                if ($char === "\n") {
                    $inLineComment = false;
                }
                continue;
            }

            if ($inBlockComment) {
                if ($char === '*' && $next === '/') {
                    $inBlockComment = false;
                    $i++;
                }
                continue;
            }

            if (!$inSingle && !$inDouble && !$inBacktick) {
                if (($char === '-' && $next === '-') || $char === '#') {
                    $inLineComment = true;
                    continue;
                }
                if ($char === '/' && $next === '*') {
                    $inBlockComment = true;
                    $i++;
                    continue;
                }
            }

            if ($char === "'" && !$inDouble && !$inBacktick) {
                if ($i > 0 && $sql[$i - 1] === '\\') {
                    $current .= $char;
                    continue;
                }
                $inSingle = !$inSingle;
            } elseif ($char === '"' && !$inSingle && !$inBacktick) {
                if ($i > 0 && $sql[$i - 1] === '\\') {
                    $current .= $char;
                    continue;
                }
                $inDouble = !$inDouble;
            } elseif ($char === '`' && !$inSingle && !$inDouble) {
                $inBacktick = !$inBacktick;
            }

            if ($char === ';' && !$inSingle && !$inDouble && !$inBacktick) {
                if (trim($current) !== '') {
                    $statements[] = trim($current);
                }
                $current = '';
            } else {
                $current .= $char;
            }
        }

        if (trim($current) !== '') {
            $statements[] = trim($current);
        }

        return $statements;
    }

    /**
     * Export a database or specific table as SQL.
     */
    public function exportSql(string $database, ?string $table = null, bool $includeStructure = true, bool $includeData = true): string
    {
        $this->useDatabase($database);
        $out = [];
        $out[] = '-- TailwindMyAdmin SQL Dump';
        $out[] = '-- Generated: ' . date('Y-m-d H:i:s');
        $out[] = '-- Database: ' . $database;
        $out[] = '';
        $out[] = 'SET FOREIGN_KEY_CHECKS=0;';
        $out[] = 'SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";';
        $out[] = '';

        $tables = $table !== null ? [$table] : array_column($this->getTables($database), 'name');

        foreach ($tables as $tbl) {
            $quotedTbl = self::quoteIdentifier($tbl);
            if ($includeStructure) {
                $createRow = $this->pdo->query("SHOW CREATE TABLE {$quotedTbl}")->fetch(PDO::FETCH_NUM);
                if ($createRow && isset($createRow[1])) {
                    $out[] = "-- --------------------------------------------------------";
                    $out[] = "-- Structure for `{$tbl}`";
                    $out[] = "-- --------------------------------------------------------";
                    $out[] = "DROP TABLE IF EXISTS {$quotedTbl};";
                    $out[] = $createRow[1] . ';';
                    $out[] = '';
                }
            }

            if ($includeData) {
                $stmt = $this->pdo->query("SELECT * FROM {$quotedTbl}");
                $rows = $stmt->fetchAll();
                if (!empty($rows)) {
                    $out[] = "-- Data for `{$tbl}`";
                    $cols = array_map([self::class, 'quoteIdentifier'], array_keys($rows[0]));
                    $colList = implode(', ', $cols);

                    foreach ($rows as $row) {
                        $vals = [];
                        foreach ($row as $val) {
                            if ($val === null) {
                                $vals[] = 'NULL';
                            } elseif (is_int($val) || is_float($val)) {
                                $vals[] = (string)$val;
                            } else {
                                $vals[] = $this->pdo->quote((string)$val);
                            }
                        }
                        $out[] = "INSERT INTO {$quotedTbl} ({$colList}) VALUES (" . implode(', ', $vals) . ");";
                    }
                    $out[] = '';
                }
            }
        }

        $out[] = 'SET FOREIGN_KEY_CHECKS=1;';
        return implode("\n", $out) . "\n";
    }
}
