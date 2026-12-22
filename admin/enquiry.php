<?php
// Receives the contact form and stores it for the panel.
declare(strict_types=1);
require __DIR__ . '/lib.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') fail('method', 405);
if (!str_starts_with($_SERVER['CONTENT_TYPE'] ?? '', 'application/json')) fail('type', 415);
if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 20000) fail('size', 413);

$in = body();
// Robots fill in the hidden field or send the form at once: answer politely, keep nothing.
if (text($in['website'] ?? '', 100) !== '' || (int) ($in['seconds'] ?? 0) < 2) send(['ok' => true]);

$row = [
    'name' => text($in['name'] ?? '', 120),
    'email' => text($in['email'] ?? '', 150),
    'phone' => text($in['phone'] ?? '', 40),
    'type' => text($in['projectType'] ?? '', 80),
    'location' => text($in['location'] ?? '', 150),
    'area' => text($in['area'] ?? '', 70),
    'start' => text($in['start'] ?? '', 80),
    'message' => text($in['message'] ?? '', 1500),
    'language' => in_array($in['language'] ?? '', ['en', 'pl', 'es'], true) ? $in['language'] : 'en',
    'page' => text($in['page'] ?? '', 120),
];
if ($row['name'] === '' || $row['message'] === '' || !filter_var($row['email'], FILTER_VALIDATE_EMAIL) || empty($in['contactConsent'])) fail('fields', 422);

$who = 'form:' . visitor();
if (too_many($who, 5, 600) || too_many('form', 60, 3600)) fail('limit', 429);
hit($who);
hit('form');

q('INSERT INTO enquiries (created, name, email, phone, type, location, area, start, message, language, page) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [gmdate('c'), ...array_values($row)]);

$to = setting('notify');
if ($to !== '') {
    $line = fn (string $v) => str_replace(["\n", "\r"], ' ', $v);
    $body = "New enquiry from the website\n\n{$row['message']}\n\n";
    foreach (['name' => 'Name', 'email' => 'Email', 'phone' => 'Phone', 'type' => 'Project type', 'location' => 'Location', 'area' => 'Floor area', 'start' => 'Planned start'] as $k => $label) {
        if ($row[$k] !== '') $body .= "$label: " . $line($row[$k]) . "\n";
    }
    $body .= "\nAll enquiries: https://www.beplan360.com/admin/\n";
    // The enquiry is already saved, so a mail problem must not show the visitor an error.
    foreach (explode(', ', $to) as $address) @mail($address, '=?UTF-8?B?' . base64_encode('Website enquiry: ' . $line($row['name'])) . '?=', $body,
        "From: BEPLAN360 <no-reply@beplan360.com>\r\nReply-To: " . $line($row['email']) . "\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit");
}
send(['ok' => true]);
