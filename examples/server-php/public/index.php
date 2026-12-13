<?php
declare(strict_types=1);

/*
 * Cobalt Grid reference server. One entry point, plain PHP, SQLite through PDO.
 * Protocol: docs/PROTOCOL.md, binding "HTTP with polling", plus optional SSE.
 */

ini_set('display_errors', '0');
ini_set('precision', '-1');
ini_set('serialize_precision', '-1');

$src = dirname(__DIR__) . '/src';
require $src . '/http.php';
require $src . '/db.php';
require $src . '/blocks.php';
require $src . '/groups.php';
require $src . '/mutations.php';
require $src . '/changes.php';

/** Checks the bearer token when CG_TOKEN is set. Browsers cannot set it on EventSource, so SSE also takes ?token=. */
function cg_authenticate(bool $allowQueryToken): void
{
    $token = cg_settings()['token'];
    if ($token === '') {
        return;
    }
    $given = '';
    $auth = cg_header('Authorization');
    if ($auth !== null && preg_match('/^Bearer\s+(.+)$/i', $auth, $m)) {
        $given = $m[1];
    } elseif ($allowQueryToken && isset($_GET['token']) && is_string($_GET['token'])) {
        $given = $_GET['token'];
    }
    if (!hash_equals($token, $given)) {
        throw new HttpError(401, 'unauthorized', 'Missing or wrong credentials');
    }
}

function cg_route(): void
{
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $path = rawurldecode((string) parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH));
    if (str_starts_with($path, '/index.php')) {
        $path = substr($path, strlen('/index.php'));
    }
    $path = '/' . trim($path, '/');

    if ($method === 'OPTIONS') {
        http_response_code(204);
        cg_common_headers();
        header('Access-Control-Max-Age: 600');
        return;
    }

    $parts = explode('/', trim($path, '/'));
    $route = null;
    $table = null;
    if ($path === '/conformance/reset') {
        $route = 'reset';
    } elseif (count($parts) >= 2 && $parts[0] === 'tables') {
        $table = $parts[1];
        $route = match (count($parts)) {
            2 => 'info',
            3 => in_array($parts[2], ['blocks', 'mutations', 'changes', 'events', 'viewport'], true) ? $parts[2] : null,
            default => null,
        };
    }
    if ($route === null) {
        throw new HttpError(404, 'not_found', 'Unknown path');
    }

    $allowed = ['info' => 'GET', 'changes' => 'GET', 'events' => 'GET', 'blocks' => 'POST', 'mutations' => 'POST', 'viewport' => 'POST', 'reset' => 'POST'][$route];
    if ($method !== $allowed) {
        throw new HttpError(405, 'bad_request', "Use $allowed for this path", ['Allow' => $allowed . ', OPTIONS']);
    }

    // SSE does not send Cobalt-Protocol and must not require it.
    if ($route !== 'events') {
        $version = cg_header('Cobalt-Protocol');
        if ($version !== null && $version !== '1') {
            throw new HttpError(400, 'unsupported_version', 'This server speaks protocol version 1');
        }
    }
    cg_authenticate($route === 'events');

    if ($route === 'reset') {
        if (!cg_settings()['conformance']) {
            throw new HttpError(404, 'not_found', 'Unknown path');
        }
        $body = cg_read_body();
        if (trim($body) !== '') {
            cg_decode_object($body);
        }
        cg_send(200, cg_conformance_reset());
        return;
    }

    $t = cg_table((string) $table);
    switch ($route) {
        case 'info':
            cg_send(200, cg_table_info($t));
            break;
        case 'blocks':
            cg_require_json_content_type();
            cg_send(200, cg_block($t, cg_read_body()));
            break;
        case 'mutations':
            cg_require_json_content_type();
            cg_send(200, cg_mutation($t, cg_read_body()));
            break;
        case 'viewport':
            // An optional part of the protocol this server does not have. The protocol asks it to refuse.
            cg_require_json_content_type();
            throw cg_bad('This server does not support viewports');
        case 'changes':
            cg_send(200, cg_changes($t));
            break;
        case 'events':
            if (!cg_settings()['sse']) {
                throw new HttpError(404, 'not_found', 'SSE is not enabled on this server');
            }
            cg_events($t);
            break;
    }
}

try {
    cg_route();
} catch (HttpError $e) {
    cg_send_error($e);
} catch (Throwable $e) {
    error_log('cobalt-grid: ' . $e::class . ': ' . $e->getMessage());
    cg_send_error(new HttpError(500, 'internal', 'Internal server error'));
}
