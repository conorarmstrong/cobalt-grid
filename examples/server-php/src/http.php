<?php
declare(strict_types=1);

const CG_MAX_INT = 9007199254740991;
const CG_MAX_BODY = 1048576;

/** A request error. Carries the HTTP status and the protocol error code. */
final class HttpError extends Exception
{
    public function __construct(
        public int $status,
        public string $errorCode,
        string $message,
        public array $headers = []
    ) {
        parent::__construct($message);
    }
}

/** Turns whole-number floats into ints so JSON shows 25, not 25.0. */
function cg_normalise(mixed $v): mixed
{
    if (is_float($v)) {
        if (is_finite($v) && floor($v) === $v && abs($v) <= CG_MAX_INT) {
            return (int) $v;
        }
        return $v;
    }
    if (is_array($v)) {
        foreach ($v as $k => $item) {
            $v[$k] = cg_normalise($item);
        }
    }
    return $v;
}

function cg_json(mixed $v): string
{
    return json_encode(
        cg_normalise($v),
        JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR
    );
}

function cg_common_headers(): void
{
    header('Cache-Control: no-store');
    $cors = cg_settings()['cors'];
    if ($cors !== '') {
        header('Access-Control-Allow-Origin: ' . $cors);
        if ($cors !== '*') {
            header('Vary: Origin');
        }
        header('Access-Control-Allow-Headers: Cobalt-Protocol, Content-Type, Authorization');
        header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    }
}

/** Sends a JSON body. $json is already encoded. */
function cg_send(int $status, string $json, array $headers = []): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    cg_common_headers();
    foreach ($headers as $name => $value) {
        header($name . ': ' . $value);
    }
    echo $json;
}

function cg_send_error(HttpError $e): void
{
    cg_send(
        $e->status,
        cg_json(['type' => 'error', 'code' => $e->errorCode, 'message' => $e->getMessage()]),
        $e->headers
    );
}

/** True when $v is a whole JSON number from 0 to 2^53 - 1. */
function cg_is_uint(mixed $v): bool
{
    if (is_int($v)) {
        return $v >= 0 && $v <= CG_MAX_INT;
    }
    return is_float($v) && is_finite($v) && floor($v) === $v && $v >= 0 && $v <= CG_MAX_INT;
}

/** Reads a query parameter that must be a plain non-negative integer string. */
function cg_query_uint(string $name, ?int $default): int
{
    if (!isset($_GET[$name]) || !is_string($_GET[$name])) {
        if ($default === null) {
            throw new HttpError(400, 'bad_request', "Query parameter '$name' is required");
        }
        return $default;
    }
    $raw = $_GET[$name];
    if (!preg_match('/^[0-9]{1,16}$/', $raw) || (int) $raw > CG_MAX_INT) {
        throw new HttpError(400, 'bad_request', "Query parameter '$name' must be a whole number from 0");
    }
    return (int) $raw;
}

function cg_header(string $name): ?string
{
    $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
    return isset($_SERVER[$key]) && is_string($_SERVER[$key]) ? $_SERVER[$key] : null;
}

/** Checks Content-Type: application/json with an optional utf-8 charset. */
function cg_require_json_content_type(): void
{
    $ct = $_SERVER['CONTENT_TYPE'] ?? '';
    $parts = array_map('trim', explode(';', (string) $ct));
    $ok = strtolower($parts[0]) === 'application/json';
    foreach (array_slice($parts, 1) as $param) {
        if (preg_match('/^charset\s*=\s*"?([^"]*)"?$/i', $param, $m) && strtolower($m[1]) !== 'utf-8') {
            $ok = false;
        }
    }
    if (!$ok) {
        throw new HttpError(415, 'bad_request', 'Content-Type must be application/json');
    }
}

function cg_read_body(): string
{
    $len = $_SERVER['CONTENT_LENGTH'] ?? null;
    if (is_string($len) && ctype_digit($len) && (int) $len > CG_MAX_BODY) {
        throw new HttpError(413, 'too_large', 'Request body is over 1 MiB');
    }
    $body = file_get_contents('php://input', false, null, 0, CG_MAX_BODY + 1);
    if ($body === false) {
        $body = '';
    }
    if (strlen($body) > CG_MAX_BODY) {
        throw new HttpError(413, 'too_large', 'Request body is over 1 MiB');
    }
    return $body;
}

/** Decodes a JSON object body. Objects come back as stdClass, arrays as arrays. */
function cg_decode_object(string $body): stdClass
{
    try {
        $data = json_decode($body, false, 64, JSON_THROW_ON_ERROR);
    } catch (JsonException $e) {
        throw new HttpError(400, 'bad_request', 'Body is not valid JSON');
    }
    if (!$data instanceof stdClass) {
        throw new HttpError(400, 'bad_request', 'Body must be a JSON object');
    }
    return $data;
}

function cg_now_iso(): string
{
    $t = microtime(true);
    return gmdate('Y-m-d\TH:i:s', (int) $t) . sprintf('.%03dZ', (int) (($t - floor($t)) * 1000));
}
