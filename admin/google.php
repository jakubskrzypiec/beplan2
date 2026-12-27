<?php
// Reads Google Analytics 4 reports for the "Website traffic" tab with a read-only service account.
declare(strict_types=1);

const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_DATA = 'https://analyticsdata.googleapis.com/v1beta/';

function google_key(): ?array
{
    $f = data_dir() . '/google-key.json';
    return is_file($f) ? json_decode((string) file_get_contents($f), true) : null;
}

function google_forget(): void
{
    foreach (glob(data_dir() . '/traffic-*.json') as $f) unlink($f);
}

function google_save_key(string $json): void
{
    $k = json_decode($json, true);
    if (!is_array($k) || ($k['type'] ?? '') !== 'service_account' || !filter_var($k['client_email'] ?? '', FILTER_VALIDATE_EMAIL)
        || !is_string($k['private_key'] ?? null) || !openssl_pkey_get_private($k['private_key'])) fail('google-key', 422);
    $f = data_dir() . '/google-key.json';
    file_put_contents($f, json_encode(['client_email' => $k['client_email'], 'private_key' => $k['private_key']]), LOCK_EX);
    chmod($f, 0600);
}

/** @return array{int, array} */
function google_post(string $url, string $body, array $headers): array
{
    $c = curl_init($url);
    curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_HTTPHEADER => $headers, CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_TIMEOUT => 15]);
    $out = curl_exec($c);
    return [(int) curl_getinfo($c, CURLINFO_RESPONSE_CODE), is_string($out) ? (json_decode($out, true) ?: []) : []];
}

function google_token(array $key): string
{
    $b64 = fn (string $s) => rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
    $claims = $b64('{"alg":"RS256","typ":"JWT"}') . '.' . $b64(json_encode(['iss' => $key['client_email'], 'scope' => 'https://www.googleapis.com/auth/analytics.readonly',
        'aud' => 'https://oauth2.googleapis.com/token', 'iat' => time() - 30, 'exp' => time() + 3000], JSON_UNESCAPED_SLASHES));
    if (!openssl_sign($claims, $sign, $key['private_key'], OPENSSL_ALGO_SHA256)) fail('google-key', 502);
    [$status, $out] = google_post(GOOGLE_TOKEN, http_build_query(['grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer', 'assertion' => $claims . '.' . $b64($sign)]), ['Content-Type: application/x-www-form-urlencoded']);
    if ($status === 400 || $status === 401) fail('google-key', 502);
    if (empty($out['access_token'])) fail('google', 502);
    return $out['access_token'];
}

// $via: '' = everybody, 'pl' = visitors sent on from beplan.pl (the redirect marks them), 'com' = everybody else.
function google_traffic(array $key, string $property, int $days, string $via = ''): array
{
    $cache = data_dir() . "/traffic-$days" . ($via === '' ? '' : "-$via") . '.json';
    if (is_file($cache) && filemtime($cache) > time() - 900) return json_decode((string) file_get_contents($cache), true);

    $token = google_token($key);
    $pl = ['filter' => ['fieldName' => 'sessionSource', 'stringFilter' => ['matchType' => 'EXACT', 'value' => 'beplan.pl']]];
    $only = $via === '' ? [] : ['dimensionFilter' => $via === 'pl' ? $pl : ['notExpression' => $pl]];
    $ask = function (string $method, array $body) use ($token, $property): array {
        [$status, $out] = google_post(GOOGLE_DATA . "properties/$property:$method", json_encode($body), ['Content-Type: application/json', "Authorization: Bearer $token"]);
        if ($status === 401 || $status === 403) fail('google-access', 502);
        if ($status !== 200) { error_log('[beplan panel] Google Analytics ' . $status . ' ' . json_encode($out['error']['message'] ?? '')); fail('google', 502); }
        return $out;
    };
    $names = fn (array $list) => array_map(fn ($n) => ['name' => $n], $list);
    $now = ['startDate' => ($days - 1) . 'daysAgo', 'endDate' => 'today', 'name' => 'now'];
    $before = ['startDate' => (2 * $days - 1) . 'daysAgo', 'endDate' => $days . 'daysAgo', 'name' => 'before'];
    $top = fn (string $dimension, string $metric, int $limit = 12) => ['dateRanges' => [$now], 'dimensions' => $names([$dimension]), 'metrics' => $names([$metric]),
        'orderBys' => [['metric' => ['metricName' => $metric], 'desc' => true]], 'limit' => $limit];
    $one = $ask('batchRunReports', ['requests' => array_map(fn ($r) => $r + $only, [
        ['dateRanges' => [$now, $before], 'metrics' => $names(['activeUsers', 'sessions', 'screenPageViews', 'averageSessionDuration'])],
        ['dateRanges' => [$now], 'dimensions' => $names(['date']), 'metrics' => $names(['activeUsers', 'screenPageViews']), 'limit' => 100],
        $top('pagePath', 'screenPageViews', 100), $top('sessionSource', 'sessions'), $top('countryId', 'activeUsers'),
    ])])['reports'] ?? [];
    // The website sends its language in a separate "site_language" event, once per page view.
    $lang = ['filter' => ['fieldName' => 'eventName', 'stringFilter' => ['matchType' => 'EXACT', 'value' => 'site_language']]];
    $lang = ['dimensionFilter' => $only ? ['andGroup' => ['expressions' => [$lang, $only['dimensionFilter']]]] : $lang];
    $two = $ask('batchRunReports', ['requests' => [$top('contentGroup', 'eventCount') + $lang, $top('deviceCategory', 'activeUsers') + $only]])['reports'] ?? [];
    // Google cannot split the "right now" number by address.
    $live = $via === '' ? $ask('runRealtimeReport', ['metrics' => $names(['activeUsers'])]) : null;

    $out = ['connected' => true];
    foreach (['now', 'before'] as $range) $out[$range] = ['users' => 0, 'sessions' => 0, 'views' => 0, 'time' => 0];
    foreach ($one[0]['rows'] ?? [] as $r) {
        $range = $r['dimensionValues'][0]['value'] ?? '';
        if (isset($out[$range])) $out[$range] = array_combine(['users', 'sessions', 'views', 'time'], array_map(fn ($m) => (float) $m['value'], $r['metricValues']));
    }
    // Google leaves out days without visits; the dates follow the time zone of the property.
    $byDay = [];
    foreach ($one[1]['rows'] ?? [] as $r) $byDay[$r['dimensionValues'][0]['value']] = [(int) $r['metricValues'][0]['value'], (int) $r['metricValues'][1]['value']];
    try { $zone = new DateTimeZone($one[1]['metadata']['timeZone'] ?? 'Europe/Warsaw'); } catch (Exception) { $zone = new DateTimeZone('Europe/Warsaw'); }
    for ($i = $days - 1; $i >= 0; $i--) {
        $d = (new DateTime('now', $zone))->modify("-$i days")->format('Ymd');
        $out['daily'][] = ['date' => $d, 'users' => $byDay[$d][0] ?? 0, 'views' => $byDay[$d][1] ?? 0];
    }
    $list = fn (array $report) => array_map(fn ($r) => [$r['dimensionValues'][0]['value'], (int) $r['metricValues'][0]['value']], $report['rows'] ?? []);
    $out += ['pages' => $list($one[2] ?? []), 'sources' => $list($one[3] ?? []), 'countries' => $list($one[4] ?? []), 'languages' => $list($two[0] ?? []), 'devices' => $list($two[1] ?? []),
        'active' => $live === null ? null : (int) ($live['rows'][0]['metricValues'][0]['value'] ?? 0)];
    // Enquiries are counted here, so they include people who declined cookies; it is not known which address they came by.
    if ($via === '') foreach (['now' => [$days, 0], 'before' => [2 * $days, $days]] as $range => [$from, $to]) {
        $out[$range]['enquiries'] = (int) q('SELECT COUNT(*) FROM enquiries WHERE created > ? AND created <= ?', [gmdate('c', time() - $from * 86400), gmdate('c', time() - $to * 86400)])->fetchColumn();
    }
    file_put_contents($cache, json_encode($out), LOCK_EX);
    return $out;
}
