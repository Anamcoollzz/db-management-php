<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/src/Database.php';

$loginError = null;

// Handle logout / disconnect
if (isset($_GET['logout'])) {
    unset($_SESSION['db_conn']);
    header('Location: index.php');
    exit;
}

// Handle login POST
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'login') {
    if (!verifyCsrfToken($_POST['csrf_token'] ?? null)) {
        $loginError = 'Invalid session token. Please try again.';
    } else {
        $host = trim((string)($_POST['host'] ?? '127.0.0.1'));
        $port = (int)($_POST['port'] ?? 3306);
        $user = trim((string)($_POST['user'] ?? 'root'));
        $password = (string)($_POST['password'] ?? '');
        $database = trim((string)($_POST['database'] ?? ''));

        try {
            $db = new Database($host, $port > 0 ? $port : 3306, $user, $password, $database !== '' ? $database : null);
            $_SESSION['db_conn'] = [
                'host' => $host,
                'port' => $port > 0 ? $port : 3306,
                'user' => $user,
                'password' => $password,
                'database' => $database !== '' ? $database : null,
            ];
            header('Location: index.php');
            exit;
        } catch (Throwable $e) {
            $loginError = $e->getMessage();
        }
    }
}

$csrfToken = getCsrfToken();

if (empty($_SESSION['db_conn'])) {
    require __DIR__ . '/views/login.php';
    exit;
}

$conn = $_SESSION['db_conn'];
$initialDb = $conn['database'] ?? '';
require __DIR__ . '/views/app.php';
