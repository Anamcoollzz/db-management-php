<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/src/Database.php';

if (empty($_SESSION['db_conn'])) {
    jsonResponse(['ok' => false, 'error' => 'Not connected to any database server.'], 401);
}

$action = $_REQUEST['action'] ?? '';

// Export uses GET download; all mutating or JSON POST actions require CSRF token
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $csrfHeader = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? ($_POST['csrf_token'] ?? null);
    if (!verifyCsrfToken($csrfHeader)) {
        jsonResponse(['ok' => false, 'error' => 'Invalid CSRF token. Please refresh the page.'], 403);
    }
}

$conn = $_SESSION['db_conn'];
try {
    $db = new Database(
        $conn['host'],
        (int)$conn['port'],
        $conn['user'],
        $conn['password'],
        $conn['database'] ?? null
    );
} catch (Throwable $e) {
    jsonResponse(['ok' => false, 'error' => 'Connection failed: ' . $e->getMessage()], 500);
}

// Parse JSON body if Content-Type is application/json
$input = $_POST;
$contentType = $_SERVER['CONTENT_TYPE'] ?? '';
if (str_contains($contentType, 'application/json')) {
    $raw = file_get_contents('php://input');
    $decoded = json_decode($raw ?: '{}', true);
    if (is_array($decoded)) {
        $input = $decoded;
    }
}

try {
    switch ($action) {
        case 'server_info':
            jsonResponse([
                'ok' => true,
                'server' => $db->getServerInfo(),
                'databases' => $db->getDatabases(),
            ]);

        case 'databases':
            jsonResponse([
                'ok' => true,
                'databases' => $db->getDatabases(),
            ]);

        case 'tables':
            $database = (string)($_GET['db'] ?? $input['db'] ?? '');
            if ($database === '') {
                jsonResponse(['ok' => false, 'error' => 'Database name is required.'], 400);
            }
            jsonResponse([
                'ok' => true,
                'tables' => $db->getTables($database),
            ]);

        case 'browse':
            $database = (string)($_GET['db'] ?? '');
            $table = (string)($_GET['table'] ?? '');
            $page = max(1, (int)($_GET['page'] ?? 1));
            $perPage = min(200, max(10, (int)($_GET['per_page'] ?? 25)));
            $sortCol = isset($_GET['sort']) && $_GET['sort'] !== '' ? (string)$_GET['sort'] : null;
            $sortDir = (string)($_GET['dir'] ?? 'ASC');
            $search = isset($_GET['search']) ? (string)$_GET['search'] : null;

            if ($database === '' || $table === '') {
                jsonResponse(['ok' => false, 'error' => 'Database and table are required.'], 400);
            }
            $data = $db->browseTable($database, $table, $page, $perPage, $sortCol, $sortDir, $search);
            jsonResponse(['ok' => true, 'data' => $data]);

        case 'structure':
            $database = (string)($_GET['db'] ?? '');
            $table = (string)($_GET['table'] ?? '');
            if ($database === '' || $table === '') {
                jsonResponse(['ok' => false, 'error' => 'Database and table are required.'], 400);
            }
            $quoted = Database::quoteIdentifier($database) . '.' . Database::quoteIdentifier($table);
            $createRow = $db->getPdo()->query("SHOW CREATE TABLE {$quoted}")->fetch(PDO::FETCH_NUM);
            jsonResponse([
                'ok' => true,
                'columns' => $db->getColumns($database, $table),
                'indexes' => $db->getIndexes($database, $table),
                'create_sql' => $createRow[1] ?? '',
            ]);

        case 'sql':
            $sql = (string)($input['sql'] ?? '');
            $database = isset($input['db']) && $input['db'] !== '' ? (string)$input['db'] : null;
            if (trim($sql) === '') {
                jsonResponse(['ok' => false, 'error' => 'SQL query cannot be empty.'], 400);
            }
            $res = $db->executeSql($sql, $database);
            jsonResponse(['ok' => true, 'data' => $res]);

        case 'insert_row':
            $database = (string)($input['db'] ?? '');
            $table = (string)($input['table'] ?? '');
            $values = $input['values'] ?? [];
            $nulls = $input['nulls'] ?? [];
            if ($database === '' || $table === '' || !is_array($values)) {
                jsonResponse(['ok' => false, 'error' => 'Invalid insert parameters.'], 400);
            }
            $quotedTable = Database::quoteIdentifier($database) . '.' . Database::quoteIdentifier($table);
            $cols = [];
            $placeholders = [];
            $params = [];
            $i = 0;
            foreach ($values as $col => $val) {
                $cols[] = Database::quoteIdentifier((string)$col);
                if (!empty($nulls[$col])) {
                    $placeholders[] = 'NULL';
                } else {
                    $key = ":v{$i}";
                    $placeholders[] = $key;
                    $params[$key] = $val;
                    $i++;
                }
            }
            $sql = "INSERT INTO {$quotedTable} (" . implode(', ', $cols) . ') VALUES (' . implode(', ', $placeholders) . ')';
            $stmt = $db->getPdo()->prepare($sql);
            $stmt->execute($params);
            jsonResponse([
                'ok' => true,
                'insert_id' => $db->getPdo()->lastInsertId(),
                'affected_rows' => $stmt->rowCount(),
            ]);

        case 'update_row':
            $database = (string)($input['db'] ?? '');
            $table = (string)($input['table'] ?? '');
            $values = $input['values'] ?? [];
            $nulls = $input['nulls'] ?? [];
            $where = $input['where'] ?? [];
            if ($database === '' || $table === '' || empty($values) || empty($where)) {
                jsonResponse(['ok' => false, 'error' => 'Invalid update parameters.'], 400);
            }
            $quotedTable = Database::quoteIdentifier($database) . '.' . Database::quoteIdentifier($table);
            $sets = [];
            $params = [];
            $i = 0;
            foreach ($values as $col => $val) {
                $qCol = Database::quoteIdentifier((string)$col);
                if (!empty($nulls[$col])) {
                    $sets[] = "{$qCol} = NULL";
                } else {
                    $key = ":set_{$i}";
                    $sets[] = "{$qCol} = {$key}";
                    $params[$key] = $val;
                    $i++;
                }
            }
            $whereParts = [];
            $j = 0;
            foreach ($where as $col => $val) {
                $qCol = Database::quoteIdentifier((string)$col);
                if ($val === null) {
                    $whereParts[] = "{$qCol} IS NULL";
                } else {
                    $key = ":w_{$j}";
                    $whereParts[] = "{$qCol} = {$key}";
                    $params[$key] = $val;
                    $j++;
                }
            }
            $sql = "UPDATE {$quotedTable} SET " . implode(', ', $sets) . ' WHERE ' . implode(' AND ', $whereParts) . ' LIMIT 1';
            $stmt = $db->getPdo()->prepare($sql);
            $stmt->execute($params);
            jsonResponse(['ok' => true, 'affected_rows' => $stmt->rowCount()]);

        case 'delete_rows':
            $database = (string)($input['db'] ?? '');
            $table = (string)($input['table'] ?? '');
            $rowsWhere = $input['rows'] ?? [];
            if ($database === '' || $table === '' || empty($rowsWhere)) {
                jsonResponse(['ok' => false, 'error' => 'No rows specified for deletion.'], 400);
            }
            $quotedTable = Database::quoteIdentifier($database) . '.' . Database::quoteIdentifier($table);
            $deleted = 0;
            foreach ($rowsWhere as $where) {
                if (!is_array($where) || empty($where)) {
                    continue;
                }
                $whereParts = [];
                $params = [];
                $j = 0;
                foreach ($where as $col => $val) {
                    $qCol = Database::quoteIdentifier((string)$col);
                    if ($val === null) {
                        $whereParts[] = "{$qCol} IS NULL";
                    } else {
                        $key = ":w_{$j}";
                        $whereParts[] = "{$qCol} = {$key}";
                        $params[$key] = $val;
                        $j++;
                    }
                }
                $sql = "DELETE FROM {$quotedTable} WHERE " . implode(' AND ', $whereParts) . ' LIMIT 1';
                $stmt = $db->getPdo()->prepare($sql);
                $stmt->execute($params);
                $deleted += $stmt->rowCount();
            }
            jsonResponse(['ok' => true, 'deleted' => $deleted]);

        case 'create_db':
            $name = trim((string)($input['name'] ?? ''));
            $collation = trim((string)($input['collation'] ?? 'utf8mb4_unicode_ci'));
            if ($name === '') {
                jsonResponse(['ok' => false, 'error' => 'Database name is required.'], 400);
            }
            if (!preg_match('/^[a-zA-Z0-9_]+$/', $collation)) {
                $collation = 'utf8mb4_unicode_ci';
            }
            $charset = explode('_', $collation)[0] ?? 'utf8mb4';
            $sql = 'CREATE DATABASE ' . Database::quoteIdentifier($name) . " CHARACTER SET {$charset} COLLATE {$collation}";
            $db->getPdo()->exec($sql);
            jsonResponse(['ok' => true, 'message' => "Database '{$name}' created."]);

        case 'drop_db':
            $name = trim((string)($input['name'] ?? ''));
            if ($name === '') {
                jsonResponse(['ok' => false, 'error' => 'Database name is required.'], 400);
            }
            $db->getPdo()->exec('DROP DATABASE ' . Database::quoteIdentifier($name));
            jsonResponse(['ok' => true, 'message' => "Database '{$name}' dropped."]);

        case 'drop_dbs':
            $names = $input['names'] ?? [];
            if (!is_array($names) || empty($names)) {
                jsonResponse(['ok' => false, 'error' => 'No databases selected for deletion.'], 400);
            }
            $protected = ['information_schema', 'mysql', 'performance_schema', 'sys'];
            $dropped = 0;
            foreach ($names as $rawName) {
                $name = trim((string)$rawName);
                if ($name === '' || in_array(strtolower($name), $protected, true)) {
                    continue;
                }
                $db->getPdo()->exec('DROP DATABASE ' . Database::quoteIdentifier($name));
                $dropped++;
            }
            jsonResponse(['ok' => true, 'dropped' => $dropped, 'message' => "Dropped {$dropped} database(s)."]);

        case 'create_table':
            $database = trim((string)($input['db'] ?? ''));
            $tableName = trim((string)($input['table'] ?? ''));
            $columns = $input['columns'] ?? [];
            $engine = trim((string)($input['engine'] ?? 'InnoDB'));
            if ($database === '' || $tableName === '' || empty($columns)) {
                jsonResponse(['ok' => false, 'error' => 'Database, table name, and at least one column are required.'], 400);
            }
            $colDefs = [];
            $primaryKeys = [];
            $allowedTypes = ['INT', 'BIGINT', 'TINYINT', 'VARCHAR', 'TEXT', 'LONGTEXT', 'DECIMAL', 'FLOAT', 'DOUBLE', 'BOOLEAN', 'DATE', 'DATETIME', 'TIMESTAMP', 'JSON'];

            foreach ($columns as $col) {
                $cName = trim((string)($col['name'] ?? ''));
                $cType = strtoupper(trim((string)($col['type'] ?? 'VARCHAR')));
                $cLength = trim((string)($col['length'] ?? ''));
                $cNull = !empty($col['nullable']);
                $cAi = !empty($col['auto_increment']);
                $cPk = !empty($col['primary']);
                $cDefault = (string)($col['default'] ?? '');

                if ($cName === '') {
                    continue;
                }
                if (!in_array($cType, $allowedTypes, true)) {
                    $cType = 'VARCHAR';
                }

                $typeSql = $cType;
                if ($cLength !== '' && preg_match('/^[0-9,]+$/', $cLength)) {
                    $typeSql .= "({$cLength})";
                } elseif ($cType === 'VARCHAR' && $cLength === '') {
                    $typeSql .= '(255)';
                }

                $def = Database::quoteIdentifier($cName) . " {$typeSql}";
                $def .= $cNull ? ' NULL' : ' NOT NULL';
                if ($cAi) {
                    $def .= ' AUTO_INCREMENT';
                } elseif ($cDefault !== '') {
                    if (strtoupper($cDefault) === 'CURRENT_TIMESTAMP' || strtoupper($cDefault) === 'NULL') {
                        $def .= ' DEFAULT ' . strtoupper($cDefault);
                    } else {
                        $def .= ' DEFAULT ' . $db->getPdo()->quote($cDefault);
                    }
                }
                $colDefs[] = $def;
                if ($cPk) {
                    $primaryKeys[] = Database::quoteIdentifier($cName);
                }
            }

            if (empty($colDefs)) {
                jsonResponse(['ok' => false, 'error' => 'At least one valid column is required.'], 400);
            }
            if (!empty($primaryKeys)) {
                $colDefs[] = 'PRIMARY KEY (' . implode(', ', $primaryKeys) . ')';
            }
            if (!preg_match('/^[a-zA-Z0-9_]+$/', $engine)) {
                $engine = 'InnoDB';
            }
            $quotedTable = Database::quoteIdentifier($database) . '.' . Database::quoteIdentifier($tableName);
            $sql = "CREATE TABLE {$quotedTable} (\n  " . implode(",\n  ", $colDefs) . "\n) ENGINE={$engine} DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";
            $db->getPdo()->exec($sql);
            jsonResponse(['ok' => true, 'message' => "Table '{$tableName}' created."]);

        case 'truncate_table':
            $database = (string)($input['db'] ?? '');
            $table = (string)($input['table'] ?? '');
            $quotedTable = Database::quoteIdentifier($database) . '.' . Database::quoteIdentifier($table);
            $db->getPdo()->exec("TRUNCATE TABLE {$quotedTable}");
            jsonResponse(['ok' => true, 'message' => "Table '{$table}' truncated."]);

        case 'drop_table':
            $database = (string)($input['db'] ?? '');
            $table = (string)($input['table'] ?? '');
            $quotedTable = Database::quoteIdentifier($database) . '.' . Database::quoteIdentifier($table);
            $db->getPdo()->exec("DROP TABLE {$quotedTable}");
            jsonResponse(['ok' => true, 'message' => "Table '{$table}' dropped."]);

        case 'drop_empty_tables':
            $database = trim((string)($input['db'] ?? ''));
            if ($database === '') {
                jsonResponse(['ok' => false, 'error' => 'Database name is required.'], 400);
            }
            $pdo = $db->getPdo();
            $tables = $db->getTables($database);
            $dropped = [];
            $pdo->exec('SET FOREIGN_KEY_CHECKS=0');
            try {
                foreach ($tables as $tbl) {
                    if (($tbl['type'] ?? '') !== 'BASE TABLE') {
                        continue;
                    }
                    $tName = (string)$tbl['name'];
                    $quoted = Database::quoteIdentifier($database) . '.' . Database::quoteIdentifier($tName);
                    $hasRow = $pdo->query("SELECT 1 FROM {$quoted} LIMIT 1")->fetchColumn();
                    if ($hasRow === false) {
                        $pdo->exec("DROP TABLE {$quoted}");
                        $dropped[] = $tName;
                    }
                }
            } finally {
                $pdo->exec('SET FOREIGN_KEY_CHECKS=1');
            }
            $count = count($dropped);
            jsonResponse([
                'ok' => true,
                'dropped' => $dropped,
                'count' => $count,
                'message' => $count > 0 ? "Dropped {$count} empty table(s)." : 'No 0-row tables found.',
            ]);

        case 'rename_table':
            $database = (string)($input['db'] ?? '');
            $table = (string)($input['table'] ?? '');
            $newName = trim((string)($input['new_name'] ?? ''));
            if ($newName === '') {
                jsonResponse(['ok' => false, 'error' => 'New table name is required.'], 400);
            }
            $oldQ = Database::quoteIdentifier($database) . '.' . Database::quoteIdentifier($table);
            $newQ = Database::quoteIdentifier($database) . '.' . Database::quoteIdentifier($newName);
            $db->getPdo()->exec("RENAME TABLE {$oldQ} TO {$newQ}");
            jsonResponse(['ok' => true, 'message' => "Table renamed to '{$newName}'."]);

        case 'drop_column':
            $database = (string)($input['db'] ?? '');
            $table = (string)($input['table'] ?? '');
            $column = (string)($input['column'] ?? '');
            $quotedTable = Database::quoteIdentifier($database) . '.' . Database::quoteIdentifier($table);
            $db->getPdo()->exec("ALTER TABLE {$quotedTable} DROP COLUMN " . Database::quoteIdentifier($column));
            jsonResponse(['ok' => true, 'message' => "Column '{$column}' dropped."]);

        case 'add_column':
            $database = (string)($input['db'] ?? '');
            $table = (string)($input['table'] ?? '');
            $name = trim((string)($input['name'] ?? ''));
            $type = strtoupper(trim((string)($input['type'] ?? 'VARCHAR')));
            $length = trim((string)($input['length'] ?? ''));
            $nullable = !empty($input['nullable']);
            $default = (string)($input['default'] ?? '');
            if ($name === '') {
                jsonResponse(['ok' => false, 'error' => 'Column name is required.'], 400);
            }
            $allowedTypes = ['INT', 'BIGINT', 'TINYINT', 'VARCHAR', 'TEXT', 'LONGTEXT', 'DECIMAL', 'FLOAT', 'DOUBLE', 'BOOLEAN', 'DATE', 'DATETIME', 'TIMESTAMP', 'JSON'];
            if (!in_array($type, $allowedTypes, true)) {
                $type = 'VARCHAR';
            }
            $typeSql = $type;
            if ($length !== '' && preg_match('/^[0-9,]+$/', $length)) {
                $typeSql .= "({$length})";
            } elseif ($type === 'VARCHAR' && $length === '') {
                $typeSql .= '(255)';
            }
            $def = Database::quoteIdentifier($name) . " {$typeSql} " . ($nullable ? 'NULL' : 'NOT NULL');
            if ($default !== '') {
                if (strtoupper($default) === 'CURRENT_TIMESTAMP' || strtoupper($default) === 'NULL') {
                    $def .= ' DEFAULT ' . strtoupper($default);
                } else {
                    $def .= ' DEFAULT ' . $db->getPdo()->quote($default);
                }
            }
            $quotedTable = Database::quoteIdentifier($database) . '.' . Database::quoteIdentifier($table);
            $db->getPdo()->exec("ALTER TABLE {$quotedTable} ADD COLUMN {$def}");
            jsonResponse(['ok' => true, 'message' => "Column '{$name}' added."]);

        case 'export':
            $database = (string)($_GET['db'] ?? '');
            $table = isset($_GET['table']) && $_GET['table'] !== '' ? (string)$_GET['table'] : null;
            $format = (string)($_GET['format'] ?? 'sql');
            $includeStructure = ($_GET['structure'] ?? '1') === '1';
            $includeData = ($_GET['data'] ?? '1') === '1';

            if ($database === '') {
                jsonResponse(['ok' => false, 'error' => 'Database name is required.'], 400);
            }

            if ($format === 'csv' && $table !== null) {
                $quotedTable = Database::quoteIdentifier($database) . '.' . Database::quoteIdentifier($table);
                $stmt = $db->getPdo()->query("SELECT * FROM {$quotedTable}");
                $rows = $stmt->fetchAll();
                header('Content-Type: text/csv; charset=utf-8');
                header('Content-Disposition: attachment; filename="' . preg_replace('/[^a-zA-Z0-9_-]/', '_', $table) . '.csv"');
                $out = fopen('php://output', 'w');
                if (!empty($rows)) {
                    fputcsv($out, array_keys($rows[0]));
                    foreach ($rows as $row) {
                        fputcsv($out, $row);
                    }
                }
                fclose($out);
                exit;
            }

            $sqlDump = $db->exportSql($database, $table, $includeStructure, $includeData);
            $filename = $table ? "{$database}_{$table}.sql" : "{$database}.sql";
            $filename = preg_replace('/[^a-zA-Z0-9_.-]/', '_', $filename);
            header('Content-Type: application/sql; charset=utf-8');
            header('Content-Disposition: attachment; filename="' . $filename . '"');
            echo $sqlDump;
            exit;

        case 'import':
            $database = isset($_POST['db']) && $_POST['db'] !== '' ? (string)$_POST['db'] : null;
            $sqlContent = (string)($_POST['sql'] ?? '');
            if (!empty($_FILES['sql_file']['tmp_name'])) {
                $sqlContent = (string)file_get_contents($_FILES['sql_file']['tmp_name']);
            }
            if (trim($sqlContent) === '') {
                jsonResponse(['ok' => false, 'error' => 'No SQL content provided to import.'], 400);
            }
            $res = $db->executeSql($sqlContent, $database);
            jsonResponse([
                'ok' => true,
                'message' => 'SQL imported successfully (' . count($res['results']) . ' statements executed).',
                'data' => $res,
            ]);

        default:
            jsonResponse(['ok' => false, 'error' => 'Unknown action.'], 400);
    }
} catch (Throwable $e) {
    jsonResponse(['ok' => false, 'error' => $e->getMessage()], 400);
}
