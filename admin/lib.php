<?php
// Shared by api.php (panel) and enquiry.php (contact form).
declare(strict_types=1);
ini_set('display_errors', '0');

const ROOT = __DIR__ . '/..';

// Messages, accounts and backups live next to the public folder, never inside it when the host allows that.
function data_dir(): string
{
    static $dir = null;
    if ($dir !== null) return $dir;
    $outside = dirname(realpath(ROOT)) . '/beplan-data';
    if (is_dir($outside) || @mkdir($outside, 0700)) return $dir = $outside;
    $inside = __DIR__ . '/data';
    if (!is_dir($inside)) mkdir($inside, 0700);
    if (!is_file("$inside/.htaccess")) file_put_contents("$inside/.htaccess", "Require all denied\n");
    return $dir = $inside;
}

function db(): PDO
{
    static $db = null;
    if ($db) return $db;
    $db = new PDO('sqlite:' . data_dir() . '/panel.sqlite', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $db->exec('PRAGMA busy_timeout = 5000');
    $db->exec('CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, hash TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS invites (token TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS enquiries (id INTEGER PRIMARY KEY, created TEXT NOT NULL, status TEXT NOT NULL DEFAULT \'new\', name TEXT, email TEXT, phone TEXT, type TEXT, location TEXT, area TEXT, start TEXT, message TEXT, language TEXT, page TEXT);
        CREATE TABLE IF NOT EXISTS hits (key TEXT NOT NULL, at INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS hits_key ON hits (key, at);
        CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    return $db;
}

function q(string $sql, array $args = []): PDOStatement
{
    $s = db()->prepare($sql);
    $s->execute($args);
    return $s;
}

function setting(string $key, string $default = ''): string
{
    $v = q('SELECT value FROM settings WHERE key = ?', [$key])->fetchColumn();
    return $v === false ? $default : (string) $v;
}

function set_setting(string $key, string $value): void
{
    q('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [$key, $value]);
}

function send(array $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, private');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function fail(string $code, int $status = 400): never
{
    send(['ok' => false, 'error' => $code], $status);
}

function body(): array
{
    $data = json_decode((string) file_get_contents('php://input'), true);
    return is_array($data) ? $data : [];
}

// The visitor is only counted under a keyed hash; the address itself is not stored.
function visitor(): string
{
    $key = setting('salt');
    if ($key === '') set_setting('salt', $key = bin2hex(random_bytes(16)));
    return substr(hash_hmac('sha256', $_SERVER['REMOTE_ADDR'] ?? '', $key), 0, 24);
}

function too_many(string $key, int $limit, int $seconds): bool
{
    q('DELETE FROM hits WHERE at < ?', [time() - 86400]);
    return (int) q('SELECT COUNT(*) FROM hits WHERE key = ? AND at > ?', [$key, time() - $seconds])->fetchColumn() >= $limit;
}

function hit(string $key): void
{
    q('INSERT INTO hits (key, at) VALUES (?, ?)', [$key, time()]);
}

function text($value, int $max): string
{
    $value = is_scalar($value) ? (string) $value : '';
    $value = preg_replace('/[^\P{C}\n\t]/u', '', str_replace("\r\n", "\n", $value)) ?? '';
    return trim(mb_substr($value, 0, $max));
}

set_exception_handler(function (Throwable $e) {
    error_log('[beplan panel] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    fail('server', 500);
});
