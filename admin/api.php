<?php
// Everything the admin panel does on the server.
declare(strict_types=1);
require __DIR__ . '/lib.php';
require __DIR__ . '/google.php';

// Files that hold the content; the pages are built from them (tools/build-seo.js runs in the browser).
const CONTENT = ['projects-data.js', 'project-details.js', 'photo-ratios.js', 'content.js'];
const TEMPLATES = ['index.html', 'offer.html', 'projects.html', 'contact.html', 'privacy.html', 'project.html', 'sector.html'];
const CODE = ['main.js', 'work.js', 'offer.js', 'globe.js'];
const EXTRA = ['sitemap.xml', 'robots.txt', 'llms.txt'];
const DUMMY = '$2y$10$abcdefghijklmnopqrstuuW0T3mTz1rKQbQxXgqk0tJ8e1qgq8d2a';

$secure = !in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true);
ini_set('session.use_strict_mode', '1');
ini_set('session.gc_maxlifetime', '43200');
if (!is_dir(data_dir() . '/sessions')) mkdir(data_dir() . '/sessions', 0700);
session_save_path(data_dir() . '/sessions');
session_name('beplan_panel');
session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'secure' => $secure, 'httponly' => true, 'samesite' => 'Strict']);
session_start();

function user(): ?array
{
    if (empty($_SESSION['uid']) || time() - ($_SESSION['seen'] ?? 0) > 43200) return null;
    $u = q('SELECT id, email, name, version FROM users WHERE id = ?', [$_SESSION['uid']])->fetch();
    if (!$u || (int) $u['version'] !== ($_SESSION['version'] ?? 0)) return null;
    $_SESSION['seen'] = time();
    return $u;
}

function sign_in(int $id): void
{
    session_regenerate_id(true);
    $_SESSION = ['uid' => $id, 'seen' => time(), 'csrf' => bin2hex(random_bytes(24)),
        'version' => (int) q('SELECT version FROM users WHERE id = ?', [$id])->fetchColumn()];
}

function password_ok($p): string
{
    if (!is_string($p) || mb_strlen($p) < 10 || strlen($p) > 72) fail('password', 422);
    return password_hash($p, PASSWORD_BCRYPT);
}

function email_ok($e): string
{
    $e = mb_strtolower(text($e, 150));
    if (!filter_var($e, FILTER_VALIDATE_EMAIL)) fail('email', 422);
    return $e;
}

function content_version(): string
{
    return md5(implode('', array_map(fn ($f) => md5_file(ROOT . "/$f"), CONTENT)));
}

// Everything is written next to its target first and swapped in only when all of it is on the disk,
// so a full disk cannot leave the website half updated and a visitor never gets half a file.
function put_all(array $files): void
{
    $ready = [];
    try {
        foreach ($files as $name => $text) {
            $tmp = ROOT . "/$name.tmp" . bin2hex(random_bytes(4));
            $ready[$name] = $tmp;
            if (@file_put_contents($tmp, $text) !== strlen($text)) throw new RuntimeException("cannot write $name");
            chmod($tmp, 0644);
        }
        foreach ($ready as $name => $tmp) {
            for ($try = 0; !@rename($tmp, ROOT . "/$name"); $try++) {
                if ($try === 20) throw new RuntimeException("cannot replace $name");
                usleep(100000);
            }
        }
    } finally {
        foreach ($ready as $tmp) if (is_file($tmp)) unlink($tmp);
    }
}

function backup(string $by): void
{
    $dir = data_dir() . '/backups';
    if (!is_dir($dir)) mkdir($dir, 0700);
    $files = [];
    foreach (CONTENT as $f) $files[$f] = file_get_contents(ROOT . "/$f");
    file_put_contents($dir . '/' . gmdate('Ymd-His') . '-' . bin2hex(random_bytes(2)) . '.json', json_encode(['at' => gmdate('c'), 'by' => $by, 'files' => $files], JSON_UNESCAPED_UNICODE));
    foreach (array_slice(array_reverse(glob("$dir/*.json")), 60) as $old) unlink($old);
}

function invite(string $email): string
{
    $token = bin2hex(random_bytes(24));
    q('DELETE FROM invites WHERE email = ? OR expires < ?', [$email, time()]);
    q('INSERT INTO invites (token, email, expires) VALUES (?, ?, ?)', [hash('sha256', $token), $email, time() + 7 * 86400]);
    return $token;
}

$action = $_GET['a'] ?? '';
$post = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST';
$changes = ['setup', 'login', 'accept', 'logout', 'publish', 'photo', 'enquiry', 'settings', 'invite', 'remove-user', 'password', 'google-save', 'google-remove',
    'film', 'picture', 'search-client', 'search-save', 'search-remove'];
if (in_array($action, $changes, true) !== $post) fail('method', 405);

/* ---------- without signing in ---------- */
$setupFile = __DIR__ . '/setup-hash.php';
$empty = (int) q('SELECT COUNT(*) FROM users')->fetchColumn() === 0;

if ($action === 'me') {
    $u = user();
    send(['ok' => true, 'user' => $u ? ['id' => $u['id'], 'email' => $u['email'], 'name' => $u['name']] : null, 'csrf' => $u ? $_SESSION['csrf'] : null,
        'setup' => $empty && is_file($setupFile)]);
}
if (in_array($action, ['setup', 'login', 'accept'], true)) {
    // Only this site may post here, also before there is a session.
    $origin = parse_url($_SERVER['HTTP_ORIGIN'] ?? '', PHP_URL_HOST);
    if ($origin !== parse_url('http://' . ($_SERVER['HTTP_HOST'] ?? ''), PHP_URL_HOST)) fail('origin', 403);
    $in = body();
    $from = 'login:' . visitor();
    $account = 'login:' . hash('sha256', mb_strtolower(text($in['email'] ?? '', 150)));
    if (too_many($from, 20, 900) || ($action === 'login' && too_many($account, 8, 900))) fail('limit', 429);

    if ($action === 'login') {
        $u = q('SELECT id, hash FROM users WHERE email = ?', [mb_strtolower(text($in['email'] ?? '', 150))])->fetch();
        $right = password_verify(is_string($in['password'] ?? null) ? $in['password'] : '', $u['hash'] ?? DUMMY);
        if (!$u || !$right) { hit($from); hit($account); fail('login', 401); }
        sign_in((int) $u['id']);
    } elseif ($action === 'setup') {
        if (!$empty || !is_file($setupFile)) fail('setup', 403);
        if (!hash_equals((string) require $setupFile, hash('sha256', text($in['code'] ?? '', 100)))) { hit($from); fail('code', 403); }
        $email = email_ok($in['email'] ?? '');
        q('INSERT INTO users (email, name, hash, created) VALUES (?, ?, ?, ?)', [$email, text($in['name'] ?? '', 80) ?: $email, password_ok($in['password'] ?? null), gmdate('c')]);
        sign_in((int) db()->lastInsertId());
        @unlink($setupFile);
    } else {
        $inv = q('SELECT token, email FROM invites WHERE token = ? AND expires > ?', [hash('sha256', text($in['token'] ?? '', 100)), time()])->fetch();
        if (!$inv) { hit($from); fail('invite', 403); }
        $hash = password_ok($in['password'] ?? null);
        // A new link for an existing account sets a new password and signs the account out everywhere.
        q('INSERT INTO users (email, name, hash, created) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET hash = excluded.hash, version = version + 1',
            [$inv['email'], text($in['name'] ?? '', 80) ?: $inv['email'], $hash, gmdate('c')]);
        q('DELETE FROM invites WHERE token = ?', [$inv['token']]);
        sign_in((int) q('SELECT id FROM users WHERE email = ?', [$inv['email']])->fetchColumn());
    }
    $u = user();
    send(['ok' => true, 'user' => ['id' => $u['id'], 'email' => $u['email'], 'name' => $u['name']], 'csrf' => $_SESSION['csrf']]);
}

/* ---------- signed in ---------- */
$me = user();
if (!$me) fail('signed-out', 401);
if ($post && !hash_equals($_SESSION['csrf'], $_SERVER['HTTP_X_CSRF'] ?? '')) fail('csrf', 403);

switch ($action) {
    case 'logout':
        $_SESSION = [];
        session_destroy();
        send(['ok' => true]);

    case 'source':
        $files = [];
        foreach ([...CONTENT, ...TEMPLATES, ...CODE] as $f) $files[$f] = file_get_contents(ROOT . "/$f");
        send(['ok' => true, 'version' => content_version(), 'files' => $files, 'build' => file_get_contents(ROOT . '/tools/build-seo.js')]);

    case 'publish':
        $in = body();
        $files = $in['files'] ?? null;
        if (!is_array($files)) fail('files', 422);
        $lock = fopen(data_dir() . '/publish.lock', 'c');
        flock($lock, LOCK_EX);
        if (($in['version'] ?? '') !== content_version()) fail('changed', 409);
        $allowed = [...CONTENT, ...TEMPLATES, ...EXTRA];
        foreach ($files as $name => $text) {
            if (!is_string($text) || strlen($text) < 20 || !(in_array($name, $allowed, true) || preg_match('~^projects/[a-z0-9][a-z0-9-]{0,120}\.html$~D', (string) $name))) fail('files', 422);
        }
        foreach ([...CONTENT, ...TEMPLATES, ...EXTRA, 'projects/offices.html', 'projects/residential.html', 'projects/retail.html'] as $must) {
            if (!isset($files[$must])) fail('files', 422);
        }
        backup($me['name']);
        // data and project pages first, the pages that link to them last
        uksort($files, fn ($a, $b) => (int) in_array($a, TEMPLATES, true) <=> (int) in_array($b, TEMPLATES, true));
        put_all($files);
        foreach (glob(ROOT . '/projects/*.html') as $page) if (!isset($files['projects/' . basename($page)])) unlink($page);
        send(['ok' => true, 'version' => content_version(), 'pages' => count($files)]);

    case 'photo':
        $slug = (string) ($_POST['slug'] ?? '');
        $kind = (string) ($_POST['kind'] ?? '');
        $file = $_FILES['file'] ?? null;
        if (!preg_match('~^[a-z0-9][a-z0-9-]{0,100}$~D', $slug) || $slug === 'thumbs' || !in_array($kind, ['photo', 'cover'], true)) fail('files', 422);
        if (!$file || $file['error'] !== UPLOAD_ERR_OK || $file['size'] > 15e6) fail('photo', 422);
        $info = @getimagesize($file['tmp_name']);
        if (!$info || !in_array($info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true) || $info[0] * $info[1] > 30e6 || min($info[0], $info[1]) < 200) fail('photo', 422);
        // Always redrawn, so nothing but the picture itself reaches the website.
        $img = @imagecreatefromstring(file_get_contents($file['tmp_name']));
        if (!$img) fail('photo', 422);
        [$w, $h] = [imagesx($img), imagesy($img)];
        $dir = "assets/work/$slug";
        if (!is_dir(ROOT . "/$dir")) mkdir(ROOT . "/$dir", 0755, true);
        $save = function (string $name, int $sx, int $sy, int $sw, int $sh, int $dw, int $dh) use ($img, $dir): string {
            $out = imagecreatetruecolor($dw, $dh);
            imagefill($out, 0, 0, imagecolorallocate($out, 255, 255, 255));
            imagecopyresampled($out, $img, 0, 0, $sx, $sy, $dw, $dh, $sw, $sh);
            if (!imagewebp($out, ROOT . "/$dir/$name", 80)) throw new RuntimeException('cannot save photo');
            return "$dir/$name";
        };
        $id = bin2hex(random_bytes(5));
        if ($kind === 'cover') { // 2:1 from the middle, like the other covers
            $cw = (int) min($w, $h * 2);
            $ch = (int) round($cw / 2);
            $at = [intdiv($w - $cw, 2), intdiv($h - $ch, 2), $cw, $ch];
            $big = min(1600, $cw);
            send(['ok' => true, 'image' => $save("cover-$id.webp", ...[...$at, $big, (int) round($big / 2)]), 'thumb' => $save("thumb-$id.webp", ...[...$at, 640, 320])]);
        }
        $scale = min(1, 1600 / max($w, $h));
        $dw = (int) round($w * $scale);
        $dh = (int) round($h * $scale);
        send(['ok' => true, 'src' => $save("$id.webp", 0, 0, $w, $h, $dw, $dh), 'ratio' => round($dw / $dh, 3)]);

    case 'film':
        // A film arrives in small pieces, so the upload limits of the host do not matter.
        $up = (string) ($_POST['up'] ?? '');
        $file = $_FILES['file'] ?? null;
        if (!preg_match('~^[0-9a-f]{24}$~D', $up) || !$file || $file['error'] !== UPLOAD_ERR_OK) fail('film', 422);
        $dir = data_dir() . '/uploads';
        if (!is_dir($dir)) mkdir($dir, 0700);
        foreach (glob("$dir/*.part") as $old) if (filemtime($old) < time() - 86400) unlink($old);
        $part = "$dir/$up.part";
        clearstatcache();
        $have = is_file($part) ? filesize($part) : 0;
        if ($have !== (int) ($_POST['at'] ?? -1) || $have + $file['size'] > 80e6) { @unlink($part); fail('film', 422); }
        if (file_put_contents($part, file_get_contents($file['tmp_name']), FILE_APPEND | LOCK_EX) !== $file['size']) throw new RuntimeException('cannot save film');
        if (empty($_POST['last'])) send(['ok' => true]);
        // Every MP4 file starts with an "ftyp" box.
        if (file_get_contents($part, false, null, 4, 4) !== 'ftyp') { unlink($part); fail('film', 422); }
        if (!is_dir(ROOT . '/assets/films')) mkdir(ROOT . '/assets/films', 0755, true);
        $name = 'assets/films/' . bin2hex(random_bytes(5)) . '.mp4';
        if (!rename($part, ROOT . "/$name")) throw new RuntimeException('cannot move film');
        chmod(ROOT . "/$name", 0644);
        send(['ok' => true, 'src' => $name]);

    case 'picture':
        // Client logos (transparency kept) and still pictures of the films.
        $kind = (string) ($_POST['kind'] ?? '');
        $file = $_FILES['file'] ?? null;
        if (!in_array($kind, ['logo', 'still'], true) || !$file || $file['error'] !== UPLOAD_ERR_OK || $file['size'] > 15e6) fail('photo', 422);
        $info = @getimagesize($file['tmp_name']);
        if (!$info || !in_array($info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true) || $info[0] * $info[1] > 30e6 || min($info[0], $info[1]) < 8) fail('photo', 422);
        $img = @imagecreatefromstring(file_get_contents($file['tmp_name']));
        if (!$img) fail('photo', 422);
        [$w, $h] = [imagesx($img), imagesy($img)];
        $dir = $kind === 'logo' ? 'assets/logos' : 'assets/films';
        if (!is_dir(ROOT . "/$dir")) mkdir(ROOT . "/$dir", 0755, true);
        $id = bin2hex(random_bytes(5));
        $save = function (string $name, int $sx, int $sy, int $sw, int $sh, int $dw, int $dh, int $quality) use ($img, $dir): string {
            $out = imagecreatetruecolor($dw, $dh);
            imagealphablending($out, false);
            imagesavealpha($out, true);
            imagecopyresampled($out, $img, 0, 0, $sx, $sy, $dw, $dh, $sw, $sh);
            if (!imagewebp($out, ROOT . "/$dir/$name", $quality)) throw new RuntimeException('cannot save picture');
            return "$dir/$name";
        };
        if ($kind === 'logo') {
            $scale = min(1, 900 / $w, 240 / $h);
            [$dw, $dh] = [max(1, (int) round($w * $scale)), max(1, (int) round($h * $scale))];
            send(['ok' => true, 'src' => $save("$id.webp", 0, 0, $w, $h, $dw, $dh, 90), 'w' => $dw, 'h' => $dh]);
        }
        $cw = (int) min($w, floor($h * 16 / 9));
        $ch = (int) min($h, round($cw * 9 / 16));
        $at = [intdiv($w - $cw, 2), intdiv($h - $ch, 2), $cw, $ch];
        send(['ok' => true, 'poster' => $save("$id.webp", ...[...$at, 1920, 1080, 78]), 'posterMobile' => $save("$id-m.webp", ...[...$at, 1280, 720, 74])]);

    case 'enquiries':
        send(['ok' => true, 'items' => q('SELECT * FROM enquiries ORDER BY id DESC LIMIT 1000')->fetchAll()]);

    case 'enquiry':
        $in = body();
        $id = (int) ($in['id'] ?? 0);
        if (($in['status'] ?? '') === 'delete') q('DELETE FROM enquiries WHERE id = ?', [$id]);
        elseif (in_array($in['status'] ?? '', ['new', 'read', 'archived'], true)) q('UPDATE enquiries SET status = ? WHERE id = ?', [$in['status'], $id]);
        else fail('fields', 422);
        send(['ok' => true]);

    case 'traffic':
        $days = (int) ($_GET['days'] ?? 28);
        $via = (string) ($_GET['via'] ?? '');
        if (!in_array($days, [7, 28, 90], true) || !in_array($via, ['', 'pl', 'com'], true)) fail('fields', 422);
        $key = google_key();
        if (!$key || setting('ga-property') === '') send(['ok' => true, 'connected' => false]);
        session_write_close(); // Google may be slow; the other tabs must not wait for it
        send(['ok' => true] + google_traffic($key, setting('ga-property'), $days, $via));

    case 'google':
        send(['ok' => true, 'property' => setting('ga-property'), 'account' => google_key()['client_email'] ?? null]);

    case 'google-save':
        $in = body();
        $property = text($in['property'] ?? '', 20);
        if (!preg_match('~^[0-9]{5,15}$~D', $property)) fail('google-property', 422);
        if (($in['key'] ?? '') !== '') google_save_key(is_string($in['key']) ? substr($in['key'], 0, 10000) : '');
        set_setting('ga-property', $property);
        google_forget();
        send(['ok' => true]);

    case 'google-remove':
        @unlink(data_dir() . '/google-key.json');
        google_forget();
        send(['ok' => true]);

    // Google Search Console: a person signs in with their own Google account in the browser, the browser reads
    // the statistics and sends them here to keep. No Google password, token or secret ever reaches this server.
    case 'search':
        $sites = array_map(fn ($f) => json_decode((string) file_get_contents($f), true), glob(data_dir() . '/search-*.json'));
        send(['ok' => true, 'client' => setting('google-client'), 'sites' => array_values(array_filter($sites))]);

    case 'search-client':
        $id = text(body()['client'] ?? '', 200);
        if ($id !== '' && !preg_match('~^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$~D', $id)) fail('google-client', 422);
        set_setting('google-client', $id);
        send(['ok' => true]);

    case 'search-save':
        $in = body();
        $site = text($in['site'] ?? '', 300);
        if (!preg_match('~^(sc-domain:|https?://)[^\s"<>]+$~D', $site)) fail('fields', 422);
        $rows = fn ($list, int $max) => array_values(array_map(fn ($r) => [text($r[0] ?? '', 500), max(0, (int) ($r[1] ?? 0)), max(0, (int) ($r[2] ?? 0)), round((float) ($r[3] ?? 0), 1)],
            array_slice(array_filter(is_array($list) ? $list : [], 'is_array'), 0, $max)));
        $keep = ['site' => $site, 'at' => gmdate('c'), 'by' => $me['name'], 'days' => $rows($in['days'] ?? [], 600)];
        foreach (['queries', 'pages', 'countries', 'devices'] as $k) $keep[$k] = $rows($in[$k] ?? [], 200);
        $keep['position'] = round((float) ($in['position'] ?? 0), 1);
        // Google forgets everything older than 16 months; days saved here before stay.
        $f = data_dir() . '/search-' . md5($site) . '.json';
        $days = [];
        foreach ([...(is_file($f) ? json_decode((string) file_get_contents($f), true)['days'] ?? [] : []), ...$keep['days']] as $d) if (preg_match('~^\d{4}-\d\d-\d\d$~D', $d[0])) $days[$d[0]] = $d;
        ksort($days);
        $keep['days'] = array_values(array_slice($days, -4000));
        file_put_contents($f, json_encode($keep, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE), LOCK_EX);
        send(['ok' => true]);

    case 'search-remove':
        @unlink(data_dir() . '/search-' . md5(text(body()['site'] ?? '', 300)) . '.json');
        send(['ok' => true]);

    case 'history':
        $list = [];
        foreach (array_reverse(glob(data_dir() . '/backups/*.json')) as $f) {
            $b = json_decode(file_get_contents($f), true);
            $list[] = ['id' => basename($f, '.json'), 'at' => $b['at'], 'by' => $b['by']];
        }
        send(['ok' => true, 'items' => $list]);

    case 'backup':
        $id = (string) ($_GET['id'] ?? '');
        $f = data_dir() . "/backups/$id.json";
        if (!preg_match('~^[0-9]{8}-[0-9]{6}-[0-9a-f]{4}$~D', $id) || !is_file($f)) fail('missing', 404);
        send(['ok' => true, 'files' => json_decode(file_get_contents($f), true)['files']]);

    case 'team':
        send(['ok' => true, 'notify' => setting('notify'), 'users' => q('SELECT id, name, email FROM users ORDER BY id')->fetchAll(),
            'invites' => q('SELECT email FROM invites WHERE expires > ?', [time()])->fetchAll()]);

    case 'settings':
        // Up to three addresses, separated by commas.
        $list = array_values(array_unique(array_map('email_ok', preg_split('/[\s,;]+/', text(body()['notify'] ?? '', 500), -1, PREG_SPLIT_NO_EMPTY))));
        if (count($list) > 3) fail('email', 422);
        set_setting('notify', implode(', ', $list));
        send(['ok' => true]);

    case 'invite':
        send(['ok' => true, 'token' => invite(email_ok(body()['email'] ?? ''))]);

    case 'remove-user':
        $id = (int) (body()['id'] ?? 0);
        if ($id === (int) $me['id']) fail('self', 422);
        q('DELETE FROM users WHERE id = ?', [$id]);
        send(['ok' => true]);

    case 'password':
        $in = body();
        if (too_many('password:' . $me['id'], 8, 900)) fail('limit', 429);
        if (!password_verify((string) ($in['current'] ?? ''), q('SELECT hash FROM users WHERE id = ?', [$me['id']])->fetchColumn())) { hit('password:' . $me['id']); fail('login', 403); }
        q('UPDATE users SET hash = ?, version = version + 1 WHERE id = ?', [password_ok($in['password'] ?? null), $me['id']]);
        sign_in((int) $me['id']);
        send(['ok' => true, 'csrf' => $_SESSION['csrf']]);

    default:
        fail('unknown', 404);
}
