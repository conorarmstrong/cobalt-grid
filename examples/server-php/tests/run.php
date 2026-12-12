<?php
declare(strict_types=1);

/*
 * Starts the built-in server on free ports and checks the protocol with real HTTP requests.
 * Test names carry the checklist numbers from docs/PROTOCOL.md, "Conformance".
 *
 *   php tests/run.php
 *
 * Needs the curl and pdo_sqlite extensions. Uses temporary database files and removes them.
 */

if (!extension_loaded('curl')) {
    fwrite(STDERR, "The curl extension is needed to run these tests.\n");
    exit(2);
}

$root = dirname(__DIR__);
$tmp = sys_get_temp_dir() . '/cobalt-php-' . bin2hex(random_bytes(4));
mkdir($tmp);

function free_port(): int
{
    $s = stream_socket_server('tcp://127.0.0.1:0', $errno, $err);
    $name = stream_socket_get_name($s, false);
    fclose($s);
    return (int) substr($name, strrpos($name, ':') + 1);
}

/** Starts php -S. Returns [process, base URL]. */
function start_server(string $root, string $db, array $env): array
{
    $port = free_port();
    $cmd = [PHP_BINARY, '-S', "127.0.0.1:$port", '-t', $root . '/public'];
    $proc = proc_open($cmd, [0 => ['file', '/dev/null', 'r'], 1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes, $root, array_merge(getenv(), ['CG_DB' => $db, 'CG_CONFORMANCE' => '1'], $env));
    $base = "http://127.0.0.1:$port";
    for ($i = 0; $i < 100; $i++) {
        $c = @fsockopen('127.0.0.1', $port, $errno, $err, 0.1);
        if ($c) {
            fclose($c);
            return [$proc, $base];
        }
        usleep(100000);
    }
    throw new RuntimeException('Server did not start');
}

$failures = [];
$passed = 0;
$base = '';
$clientNo = 0;

/** One HTTP request. Returns ['status', 'headers' (lowercase names), 'raw', 'json']. */
function http(string $method, string $url, mixed $body = null, array $headers = []): array
{
    $ch = curl_init($url);
    $h = [];
    foreach ($headers as $k => $v) {
        $h[] = "$k: $v";
    }
    if ($body !== null) {
        $h[] = 'Content-Type: ' . ($headers['Content-Type'] ?? 'application/json');
    }
    $h = array_values(array_unique($h));
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HEADER => true,
        CURLOPT_HTTPHEADER => $h,
        CURLOPT_TIMEOUT => 30,
    ]);
    if ($body !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, is_string($body) ? $body : json_encode($body));
    }
    return parse_response($ch, (string) curl_exec($ch));
}

function parse_response(CurlHandle $ch, string $out): array
{
    $size = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    $head = substr($out, 0, $size);
    $raw = substr($out, $size);
    $headers = [];
    foreach (explode("\r\n", $head) as $line) {
        if (str_contains($line, ':')) {
            [$k, $v] = explode(':', $line, 2);
            $headers[strtolower(trim($k))] = trim($v);
        }
    }
    return ['status' => curl_getinfo($ch, CURLINFO_RESPONSE_CODE), 'headers' => $headers, 'raw' => $raw, 'json' => json_decode($raw, true)];
}

function check(bool $cond, string $msg): void
{
    if (!$cond) {
        throw new AssertionError($msg);
    }
}

function same(mixed $actual, mixed $expected, string $what): void
{
    $equal = $actual === $expected || (is_numeric($actual) && is_numeric($expected) && $actual == $expected);
    check($equal, "$what: expected " . json_encode($expected) . ', got ' . json_encode($actual));
}

function test(string $name, callable $fn): void
{
    global $failures, $passed, $base;
    try {
        $fn();
        $passed++;
        echo "  ok   $name\n";
    } catch (Throwable $e) {
        $failures[] = "$name: " . $e->getMessage();
        echo "  FAIL $name\n       " . $e->getMessage() . "\n";
    }
}

const T = 'cg_conformance';

function url(string $path): string
{
    global $base;
    return $base . $path;
}

function reset_fixture(): int
{
    $r = http('POST', url('/conformance/reset'));
    check($r['status'] === 200 && $r['json']['type'] === 'resetDone', 'reset failed');
    return $r['json']['seq'];
}

function info(): array
{
    return http('GET', url('/tables/' . T))['json'];
}

function blockReq(int $s, int $e, array $extra = []): array
{
    return array_merge(['type' => 'blockRequest', 'table' => T, 'startRow' => $s, 'endRow' => $e, 'sortModel' => [], 'filters' => [], 'quickSearch' => '', 'groupColumns' => []], $extra);
}

function block(int $s, int $e, array $extra = []): array
{
    return http('POST', url('/tables/' . T . '/blocks'), blockReq($s, $e, $extra));
}

function keys(array $r): array
{
    check($r['status'] === 200, 'block status ' . $r['status'] . ' ' . $r['raw']);
    return array_map(fn($row) => $row['key'], $r['json']['rows']);
}

function rkeys(int $from, int $to): array
{
    $out = [];
    for ($i = $from; $i <= $to; $i++) {
        $out[] = sprintf('r%03d', $i);
    }
    return $out;
}

function cid(): string
{
    global $clientNo;
    return 'client-' . (++$clientNo);
}

function mut(array $ops, ?string $client = null, ?string $id = null): array
{
    return http('POST', url('/tables/' . T . '/mutations'), [
        'type' => 'mutation', 'table' => T, 'clientId' => $client ?? cid(), 'mutationId' => $id ?? '1', 'operations' => $ops,
    ]);
}

function set(string $key, string $col, mixed $value, mixed $before, int $base): array
{
    return ['op' => 'set', 'key' => $key, 'column' => $col, 'value' => $value, 'before' => $before, 'baseVersion' => $base];
}

function changes(int $since, string $query = ''): array
{
    return http('GET', url('/tables/' . T . "/changes?since=$since$query"));
}

function filterKeys(array $filter): array
{
    $r = block(0, 50, ['filters' => [$filter]]);
    $k = keys($r);
    same($r['json']['totalRows'], count($k), 'totalRows');
    return $k;
}

function code(array $r): string
{
    return $r['json']['results'][0]['error']['code'] ?? ($r['json']['results'][0]['status'] ?? '?');
}

function f(string $col, string $op, mixed $value = null, array $more = []): array
{
    return array_merge(['colKey' => $col, 'operator' => $op, 'value' => $value], $more);
}

[$proc, $base] = start_server($root, "$tmp/a.sqlite", []);
echo "Server A (default) at $base\n";

echo "\nFixture and discovery\n";
test('1 reset', function () {
    $r = http('POST', url('/conformance/reset'));
    check($r['status'] === 200 && $r['json']['type'] === 'resetDone' && $r['json']['table'] === T && is_int($r['json']['seq']), $r['raw']);
});
test('2 tableInfo', function () {
    $S = reset_fixture();
    $r = http('GET', url('/tables/' . T));
    $j = $r['json'];
    same($j['protocol'], 1, 'protocol');
    same($j['keyMode'], 'both', 'keyMode');
    same($j['seq'], $S, 'seq');
    $expect = [
        ['name', 'text', true, true], ['qty', 'number', true, false], ['amount', 'number', true, false], ['active', 'boolean', true, false],
        ['due', 'date', true, false], ['status', 'text', true, true], ['code', 'text', false, true],
    ];
    same(count($j['columns']), 7, 'column count');
    foreach ($expect as $i => [$key, $type, $editable, $searchable]) {
        $c = $j['columns'][$i];
        check($c['key'] === $key && $c['type'] === $type && $c['nullable'] === true && $c['editable'] === ($key !== 'code')
            && $c['sortable'] && $c['filterable'], "column $key");
    }
    foreach (['name', 'status', 'code'] as $k) {
        check(array_values(array_filter($j['columns'], fn($c) => $c['key'] === $k))[0]['searchable'] === true, "$k searchable");
    }
    foreach (['qty', 'amount', 'active', 'due'] as $k) {
        check(array_values(array_filter($j['columns'], fn($c) => $c['key'] === $k))[0]['searchable'] === false, "$k not searchable");
    }
});
test('3 limits and features', function () {
    $j = info();
    foreach (['maxBlockSize', 'maxOperations', 'maxChanges'] as $k) {
        check($j['limits'][$k] >= 100, $k);
    }
    check($j['limits']['maxWait'] >= 0 && $j['limits']['maxWait'] <= 30, 'maxWait');
    foreach (['longPoll', 'sse', 'websocket', 'presence', 'regex'] as $k) {
        check(is_bool($j['features'][$k]), $k);
    }
});
test('4 unknown table', function () {
    $r = http('GET', url('/tables/no_such_table'));
    check($r['status'] === 404 && $r['json']['code'] === 'not_found', $r['raw']);
});
test('5 unsupported version', function () {
    $r = http('GET', url('/tables/' . T), null, ['Cobalt-Protocol' => '2']);
    check($r['status'] === 400 && $r['json']['code'] === 'unsupported_version', $r['raw']);
});
test('6 no protocol header', function () {
    check(http('GET', url('/tables/' . T))['status'] === 200, 'status');
    check(http('GET', url('/tables/' . T), null, ['Cobalt-Protocol' => '1'])['status'] === 200, 'status with header');
});
test('7 headers on every reply', function () {
    $replies = [
        http('GET', url('/tables/' . T)),
        http('GET', url('/tables/nope')),
        http('GET', url('/nowhere')),
        http('GET', url('/tables/' . T . '/blocks')),
        block(0, 1000),
        changes(0),
        http('GET', url('/tables/' . T . '/changes')),
    ];
    foreach ($replies as $r) {
        check(str_starts_with($r['headers']['content-type'] ?? '', 'application/json'), 'content-type on ' . $r['status']);
        check(($r['headers']['cache-control'] ?? '') === 'no-store', 'cache-control on ' . $r['status']);
    }
});
test('8 wrong content type', function () {
    $r = http('POST', url('/tables/' . T . '/blocks'), '{}', ['Content-Type' => 'text/plain']);
    check($r['status'] === 415 && $r['json']['code'] === 'bad_request', $r['raw']);
    $r = http('POST', url('/tables/' . T . '/blocks'), json_encode(blockReq(0, 1)), ['Content-Type' => 'application/json; charset=utf-8']);
    check($r['status'] === 200, 'utf-8 charset is allowed');
    $r = http('POST', url('/tables/' . T . '/blocks'), json_encode(blockReq(0, 1)), ['Content-Type' => 'application/json; charset=latin1']);
    check($r['status'] === 415, 'other charset is refused');
});
test('405 wrong method has Allow', function () {
    $r = http('GET', url('/tables/' . T . '/blocks'));
    check($r['status'] === 405 && $r['json']['code'] === 'bad_request' && isset($r['headers']['allow']), $r['raw']);
});

echo "\nReading\n";
test('9 first block', function () {
    $S = reset_fixture();
    $r = block(0, 10);
    same($r['json']['totalRows'], 50, 'totalRows');
    same($r['json']['seq'], $S, 'seq');
    same(keys($r), rkeys(1, 10), 'keys');
    foreach ($r['json']['rows'] as $i => $row) {
        $n = $i + 1;
        $p = sprintf('%03d', $n);
        same($row['version'], 1, 'version');
        same(array_keys($row['values']), ['name', 'qty', 'amount', 'active', 'due', 'status', 'code'], 'value keys');
        $status = $n % 10 === 0 ? null : ['open', 'closed', 'held'][$n % 3];
        $want = ['name' => ($n % 5 === 0 ? 'ROW ' : 'Row ') . $p, 'qty' => $n, 'amount' => $n * 2.5, 'active' => $n % 2 === 1, 'due' => sprintf('2026-03-%02d', (($n - 1) % 28) + 1), 'status' => $status, 'code' => "C-$p"];
        foreach ($want as $k => $v) {
            check($row['values'][$k] === $v || (is_float($v) && $row['values'][$k] == $v), "row $n $k: " . json_encode($row['values'][$k]) . ' vs ' . json_encode($v));
        }
    }
    check(str_contains($r['raw'], '"amount":25,'), 'whole numbers are written without .0');
});
test('10 last page', function () {
    reset_fixture();
    $r = block(45, 55);
    same(keys($r), rkeys(46, 50), 'keys');
    same($r['json']['totalRows'], 50, 'total');
});
test('11 past the end', function () {
    reset_fixture();
    $r = block(60, 70);
    same(keys($r), [], 'keys');
    same($r['json']['totalRows'], 50, 'total');
});
test('12 bad ranges', function () {
    foreach ([[5, 5], [6, 5], [-1, 5]] as [$s, $e]) {
        $r = block($s, $e);
        check($r['status'] === 400 && $r['json']['code'] === 'bad_request', "$s-$e");
    }
    $r = http('POST', url('/tables/' . T . '/blocks'), blockReq(0, 1, ['endRow' => 2.5]));
    check($r['status'] === 400, 'non-integer endRow');
});
test('13 too large', function () {
    $max = info()['limits']['maxBlockSize'];
    $r = block(0, $max + 1);
    check($r['status'] === 413 && $r['json']['code'] === 'too_large', $r['raw']);
    check(block(0, $max)['status'] === 200, 'max is fine');
});
test('14 table and type must match', function () {
    $r = http('POST', url('/tables/' . T . '/blocks'), blockReq(0, 1, ['table' => 'other']));
    check($r['status'] === 400, 'table');
    $r = http('POST', url('/tables/' . T . '/blocks'), blockReq(0, 1, ['type' => 'mutation']));
    check($r['status'] === 400, 'type');
    $b = blockReq(0, 1);
    unset($b['type']);
    check(http('POST', url('/tables/' . T . '/blocks'), $b)['status'] === 400, 'missing type');
});
test('15 sort qty desc', function () {
    reset_fixture();
    same(keys(block(0, 3, ['sortModel' => [['colKey' => 'qty', 'direction' => 'desc']]])), ['r050', 'r049', 'r048'], 'keys');
});
test('16 sort name asc is case insensitive', function () {
    reset_fixture();
    same(keys(block(0, 50, ['sortModel' => [['colKey' => 'name', 'direction' => 'asc']]])), rkeys(1, 50), 'keys');
});
test('17 sort status asc, nulls last', function () {
    $k = keys(block(0, 50, ['sortModel' => [['colKey' => 'status', 'direction' => 'asc']]]));
    same(array_slice($k, -5), ['r010', 'r020', 'r030', 'r040', 'r050'], 'last five');
});
test('18 nulls first', function () {
    $k = keys(block(0, 50, ['sortModel' => [['colKey' => 'status', 'direction' => 'asc', 'nullsPosition' => 'first']]]));
    same(array_slice($k, 0, 5), ['r010', 'r020', 'r030', 'r040', 'r050'], 'first five');
});
test('19 status desc', function () {
    $k = keys(block(0, 50, ['sortModel' => [['colKey' => 'status', 'direction' => 'desc']]]));
    same(array_slice($k, 0, 3), ['r003', 'r006', 'r009'], 'first three');
    same(array_slice($k, -5), ['r010', 'r020', 'r030', 'r040', 'r050'], 'last five');
});
test('20 two sort items', function () {
    $k = keys(block(0, 50, ['sortModel' => [['colKey' => 'status', 'direction' => 'asc'], ['colKey' => 'qty', 'direction' => 'desc']]]));
    same(array_slice($k, 0, 5), ['r049', 'r046', 'r043', 'r037', 'r034'], 'first five');
});
test('21 stable paging', function () {
    $m = [['colKey' => 'active', 'direction' => 'asc']];
    $all = keys(block(0, 50, ['sortModel' => $m]));
    same(array_merge(keys(block(0, 25, ['sortModel' => $m])), keys(block(25, 50, ['sortModel' => $m]))), $all, 'two blocks');
    same(count(array_unique($all)), 50, 'each key once');
});
test('22 filters', function () {
    reset_fixture();
    $odd = array_values(array_filter(rkeys(1, 50), fn($k) => (int) substr($k, 1) % 2 === 1));
    $byStatus = fn(string $s) => array_values(array_filter(rkeys(1, 50), function ($k) use ($s) {
        $n = (int) substr($k, 1);
        return $n % 10 !== 0 && ['open', 'closed', 'held'][$n % 3] === $s;
    }));
    $nulls = ['r010', 'r020', 'r030', 'r040', 'r050'];
    $cases = [
        ['name contains', f('name', 'contains', 'row 01'), rkeys(10, 19)],
        ['name contains, case sensitive', f('name', 'contains', 'ROW 01', ['caseSensitive' => true]), ['r010', 'r015']],
        ['status notContains', f('status', 'notContains', 'o'), $byStatus('held')],
        ['status equals OPEN', f('status', 'equals', 'OPEN'), $byStatus('open')],
        ['status equals OPEN cs', f('status', 'equals', 'OPEN', ['caseSensitive' => true]), []],
        ['status notEquals', f('status', 'notEquals', 'open'), array_values(array_filter(rkeys(1, 50), fn($k) => in_array($k, $byStatus('closed')) || in_array($k, $byStatus('held'))))],
        ['name startsWith', f('name', 'startsWith', 'row 00'), rkeys(1, 9)],
        ['name endsWith', f('name', 'endsWith', '5'), ['r005', 'r015', 'r025', 'r035', 'r045']],
        ['qty gt', f('qty', 'gt', 45), rkeys(46, 50)],
        ['qty gte', f('qty', 'gte', 45), rkeys(45, 50)],
        ['qty lt', f('qty', 'lt', 3), rkeys(1, 2)],
        ['qty lte', f('qty', 'lte', 3), rkeys(1, 3)],
        ['qty between', f('qty', 'between', 10, ['valueTo' => 20]), rkeys(10, 20)],
        ['qty between reversed', f('qty', 'between', 20, ['valueTo' => 10]), rkeys(10, 20)],
        ['due between', f('due', 'between', '2026-03-01', ['valueTo' => '2026-03-03']), ['r001', 'r002', 'r003', 'r029', 'r030', 'r031']],
        ['due gt', f('due', 'gt', '2026-03-27'), ['r028']],
        ['name gt', f('name', 'gt', 'row 045'), rkeys(46, 50)],
        ['amount equals', f('amount', 'equals', 25), ['r010']],
        ['active equals', f('active', 'equals', true), $odd],
        ['status in with null', f('status', 'in', ['held', null]), array_values(array_filter(rkeys(1, 50), fn($k) => in_array($k, $byStatus('held')) || in_array($k, $nulls)))],
        ['status notIn', f('status', 'notIn', ['held']), array_values(array_filter(rkeys(1, 50), fn($k) => !in_array($k, $byStatus('held'))))],
        ['status in empty', f('status', 'in', []), []],
        ['status isEmpty', f('status', 'isEmpty'), $nulls],
        ['status isNotEmpty', f('status', 'isNotEmpty'), array_values(array_diff(rkeys(1, 50), $nulls))],
    ];
    foreach ($cases as [$label, $filter, $want]) {
        same(filterKeys($filter), $want, $label);
    }
    $r = block(0, 50, ['filters' => [f('status', 'equals', 'held'), f('qty', 'lt', 20)]]);
    same(keys($r), ['r002', 'r005', 'r008', 'r011', 'r014', 'r017'], 'two filters');
    same(count(filterKeys(f('status', 'notIn', []))), 50, 'notIn empty matches all');
});
test('22b LIKE characters are literal', function () {
    same(filterKeys(f('name', 'contains', '%')), [], 'percent');
    same(filterKeys(f('name', 'contains', '_')), [], 'underscore');
    same(filterKeys(f('name', 'contains', "'; DROP TABLE x; --")), [], 'quote');
    same(count(keys(block(0, 1))), 1, 'table still there');
});
test('23 quick search', function () {
    same(keys(block(0, 50, ['quickSearch' => 'row 01 held'])), ['r011', 'r014', 'r017'], 'three tokens');
    same(count(keys(block(0, 50, ['quickSearch' => '  HELD  ']))), 15, 'held');
    same(keys(block(0, 50, ['quickSearch' => 'c-04'])), rkeys(40, 49), 'code');
    same(count(keys(block(0, 50, ['quickSearch' => '   ']))), 50, 'blank');
});
test('24 groupColumns', function () {
    check(info()['features']['grouping'] === true, 'grouping feature');
    check(block(0, 50, ['groupColumns' => ['nope']])['status'] === 400, 'unknown group column');
    $r = block(0, 50, ['groupColumns' => ['status']]);
    same($r['json']['rows'], [], 'a group level has no rows');
});
test('25 bad sorts and filters', function () {
    $bad = [
        ['sortModel' => [['colKey' => 'nope', 'direction' => 'asc']]],
        ['sortModel' => [['colKey' => 'qty', 'direction' => 'up']]],
        ['filters' => [f('nope', 'equals', 1)]],
        ['filters' => [f('qty', 'unknownOp', 1)]],
        ['filters' => [f('qty', 'contains', 'x')]],
        ['filters' => [f('name', 'between', 'a', ['valueTo' => 'b'])]],
        ['filters' => [f('qty', 'equals', '10')]],
        ['filters' => [f('due', 'equals', '2026-02-30')]],
        ['filters' => [f('active', 'gt', true)]],
        ['filters' => [f('qty', 'in', 5)]],
    ];
    foreach ($bad as $i => $extra) {
        $r = block(0, 5, $extra);
        check($r['status'] === 400 && $r['json']['code'] === 'bad_request', "case $i: " . $r['raw']);
    }
});
test('26 regex is off', function () {
    check(info()['features']['regex'] === false, 'feature flag');
    $r = block(0, 5, ['filters' => [f('name', 'regex', '^row')]]);
    check($r['status'] === 400, 'regex refused');
});

echo "\nWriting and results\n";
test('27 set', function () {
    $S = reset_fixture();
    $r = mut([set('r001', 'name', 'Alpha', 'Row 001', 1)]);
    check($r['status'] === 200, $r['raw']);
    same($r['json']['seq'], $S + 1, 'seq');
    $x = $r['json']['results'][0];
    same([$x['index'], $x['op'], $x['status'], $x['key'], $x['version'], $x['value']], [0, 'set', 'applied', 'r001', 2, 'Alpha'], 'result');
    $b = block(0, 1);
    same($b['json']['rows'][0]['values']['name'], 'Alpha', 'name');
    same($b['json']['rows'][0]['version'], 2, 'version');
    same($b['json']['seq'], $S + 1, 'block seq');
    same(info()['seq'], $S + 1, 'tableInfo seq');
});
test('28 different field, no conflict', function () {
    reset_fixture();
    mut([set('r001', 'name', 'Alpha', 'Row 001', 1)]);
    $r = mut([set('r001', 'qty', 7, 1, 1)]);
    same($r['json']['results'][0]['status'], 'applied', 'status');
    same($r['json']['results'][0]['version'], 3, 'version');
});
test('29 same field conflict', function () {
    reset_fixture();
    mut([set('r001', 'name', 'Alpha', 'Row 001', 1)]);
    $r = mut([set('r001', 'name', 'Beta', 'Row 001', 1)]);
    $x = $r['json']['results'][0];
    same($x['status'], 'rejected', 'status');
    same($x['error']['code'], 'version_conflict', 'code');
    same($x['error']['column'], 'name', 'column');
    same($x['current']['version'], 2, 'current version');
    same($x['current']['values']['name'], 'Alpha', 'current name');
    same(count($x['current']['values']), 7, 'all columns');
    same($r['json']['seq'], null, 'seq null');
});
test('30 matching version wins over stale before', function () {
    reset_fixture();
    $r = mut([set('r005', 'name', 'Fresh', 'something old', 1)]);
    same($r['json']['results'][0]['status'], 'applied', 'status');
});
test('31 to 34 set rejections', function () {
    reset_fixture();
    same(code(mut([set('zzz', 'name', 'x', null, 1)])), 'unknown_row', 'unknown row');
    same(code(mut([set('r001', 'code', 'x', 'C-001', 1)])), 'forbidden', 'read-only');
    same(code(mut([set('r001', 'nope', 'x', null, 1)])), 'bad_request', 'unknown column');
    $cases = [['status', 'done'], ['qty', 1.5], ['qty', '3'], ['qty', 2000000000], ['due', '2026-02-30'], ['name', str_repeat('x', 201)], ['active', 'yes']];
    foreach ($cases as [$col, $val]) {
        $r = mut([set('r001', $col, $val, 'ignored', 1)]);
        same(code($r), 'validation_failed', "$col " . json_encode($val));
    }
    same(code(mut([set('r001', 'name', str_repeat('x', 200), null, 1)])), 'applied', '200 characters is fine');
});
test('35 all rejected, no seq', function () {
    $S = reset_fixture();
    $r = mut([set('zzz', 'name', 'x', null, 1)]);
    same($r['json']['seq'], null, 'seq');
    same(info()['seq'], $S, 'tableInfo');
    same(changes($S)['json']['events'], [], 'events');
});
test('36 partial acceptance', function () {
    $S = reset_fixture();
    $r = mut([set('r001', 'name', 'Ok', 'Row 001', 1), set('r002', 'status', 'bad', null, 1)]);
    same($r['json']['seq'], $S + 1, 'seq');
    same([$r['json']['results'][0]['status'], $r['json']['results'][1]['status']], ['applied', 'rejected'], 'statuses');
    $c = changes($S)['json'];
    same(count($c['events']), 1, 'one event');
    same(count($c['events'][0]['entries']), 1, 'one entry');
});
test('37 two sets in one mutation', function () {
    reset_fixture();
    $r = mut([set('r002', 'name', 'N', 'Row 002', 1), set('r002', 'qty', 9, 2, 1)]);
    same([$r['json']['results'][0]['version'], $r['json']['results'][1]['version']], [2, 3], 'versions');
});
test('38 add', function () {
    reset_fixture();
    $r = mut([['op' => 'add', 'key' => 'k-1', 'values' => ['name' => 'New']]]);
    $x = $r['json']['results'][0];
    same([$x['status'], $x['key'], $x['version'], $x['afterKey']], ['applied', 'k-1', 1, 'r050'], 'result');
    same(count($x['values']), 7, 'seven columns');
    same($x['values']['name'], 'New', 'name');
    same($x['values']['qty'], null, 'qty null');
    $b = block(50, 51);
    same(keys($b), ['k-1'], 'keys');
    same($b['json']['totalRows'], 51, 'total');
});
test('39 duplicate key', function () {
    reset_fixture();
    same(code(mut([['op' => 'add', 'key' => 'r005', 'values' => (object) []]])), 'duplicate_key', 'code');
});
test('40 add positions', function () {
    reset_fixture();
    $r = mut([
        ['op' => 'add', 'key' => 'first', 'values' => (object) [], 'afterKey' => null],
        ['op' => 'add', 'key' => 'mid', 'values' => (object) [], 'afterKey' => 'r010'],
        ['op' => 'add', 'key' => 'last', 'values' => (object) [], 'afterKey' => 'zzz'],
    ]);
    $res = $r['json']['results'];
    same([$res[0]['afterKey'], $res[1]['afterKey'], $res[2]['afterKey']], [null, 'r010', 'r050'], 'afterKeys');
    $all = keys(block(0, 60));
    same($all[0], 'first', 'first');
    same($all[array_search('r010', $all) + 1], 'mid', 'after r010');
    same($all[count($all) - 1], 'last', 'last');
    same(count($all), 53, 'count');
});
test('41 temporary key', function () {
    $S = reset_fixture();
    $r = mut([
        ['op' => 'add', 'key' => 'tmp:a', 'temporary' => true, 'values' => ['name' => 'T']],
        set('tmp:a', 'qty', 4, null, 1),
    ]);
    $a = $r['json']['results'][0];
    $s = $r['json']['results'][1];
    check(!str_starts_with($a['key'], 'tmp:') && $a['tempKey'] === 'tmp:a' && $a['status'] === 'applied', 'add result ' . $r['raw']);
    same([$s['status'], $s['key'], $s['version']], ['applied', $a['key'], 2], 'set result');
    $e = changes($S)['json']['events'][0]['entries'];
    same([$e[0]['kind'], $e[0]['key'], $e[0]['tempKey']], ['add', $a['key'], 'tmp:a'], 'add entry');
    same([$e[1]['kind'], $e[1]['key'], $e[1]['fields']], ['update', $a['key'], ['qty' => 4]], 'update entry');
});
test('42 malformed temporary keys', function () {
    reset_fixture();
    same(code(mut([['op' => 'add', 'key' => 'x1', 'temporary' => true, 'values' => (object) []]])), 'bad_request', 'temporary with real key');
    same(code(mut([['op' => 'add', 'key' => 'tmp:x', 'temporary' => false, 'values' => (object) []]])), 'bad_request', 'tmp key not temporary');
    same(code(mut([['op' => 'add', 'key' => 'tmp:x', 'values' => (object) []]])), 'bad_request', 'tmp key, flag absent');
    $r = mut([['op' => 'add', 'key' => 'tmp:d', 'temporary' => true, 'values' => (object) []], ['op' => 'add', 'key' => 'tmp:d', 'temporary' => true, 'values' => (object) []]]);
    same($r['json']['results'][1]['error']['code'], 'bad_request', 'reused temporary key');
});
test('42b row keys count characters, not bytes', function () {
    reset_fixture();
    $key = str_repeat("\u{1F600}", 100);
    $r = mut([['op' => 'add', 'key' => $key, 'values' => (object) []]]);
    same($r['json']['results'][0]['status'] ?? null, 'applied', 'a key of 100 emoji is accepted');
    $r = mut([['op' => 'remove', 'key' => $key]]);
    same($r['json']['results'][0]['status'] ?? null, 'applied', 'and found again');
    same(code(mut([['op' => 'add', 'key' => str_repeat("\u{1F600}", 257), 'values' => (object) []]])), 'bad_request', '257 characters is too long');
});
test('43 rejected add makes later ops fail', function () {
    reset_fixture();
    $r = mut([['op' => 'add', 'key' => 'tmp:b', 'temporary' => true, 'values' => ['status' => 'bad']], set('tmp:b', 'qty', 1, null, 1)]);
    same([$r['json']['results'][0]['error']['code'], $r['json']['results'][1]['error']['code']], ['validation_failed', 'unknown_row'], 'codes');
});
test('44 add with read-only column', function () {
    reset_fixture();
    same(code(mut([['op' => 'add', 'key' => 'c1', 'values' => ['code' => 'X']]])), 'forbidden', 'code');
});
test('45 remove', function () {
    reset_fixture();
    same(code(mut([['op' => 'remove', 'key' => 'r003']])), 'applied', 'first');
    $b = block(0, 50);
    same($b['json']['totalRows'], 49, 'total');
    check(!in_array('r003', keys($b)), 'gone');
    same(code(mut([['op' => 'remove', 'key' => 'r003']])), 'unknown_row', 'second');
});
test('46 remove with baseVersion', function () {
    reset_fixture();
    mut([set('r004', 'name', 'x', 'Row 004', 1)]);
    same(code(mut([['op' => 'remove', 'key' => 'r004', 'baseVersion' => 1]])), 'version_conflict', 'stale');
    same(code(mut([['op' => 'remove', 'key' => 'r004', 'baseVersion' => 2]])), 'applied', 'current');
    reset_fixture();
    same(code(mut([['op' => 'remove', 'key' => 'r004', 'baseVersion' => 1]])), 'applied', 'fresh row');
});
test('47 move', function () {
    reset_fixture();
    $r = mut([['op' => 'move', 'key' => 'r050', 'afterKey' => null]]);
    $x = $r['json']['results'][0];
    same([$x['status'], $x['version'], $x['afterKey']], ['applied', 2, null], 'result');
    same(keys(block(0, 1)), ['r050'], 'first');
    mut([['op' => 'move', 'key' => 'r001', 'afterKey' => 'r005']]);
    $all = keys(block(0, 50));
    same($all[array_search('r005', $all) + 1], 'r001', 'after r005');
    same(count($all), 50, 'count');
});
test('48 move rejections', function () {
    reset_fixture();
    same(code(mut([['op' => 'move', 'key' => 'r002', 'afterKey' => 'r002']])), 'bad_request', 'self');
    same(code(mut([['op' => 'move', 'key' => 'r002', 'afterKey' => 'zzz']])), 'unknown_row', 'unknown afterKey');
    same(code(mut([['op' => 'move', 'key' => 'r006', 'afterKey' => null, 'baseVersion' => 9]])), 'version_conflict', 'version');
});
test('49 envelope errors', function () {
    $S = reset_fixture();
    $base = ['type' => 'mutation', 'table' => T, 'clientId' => 'e1', 'mutationId' => 'm1', 'operations' => [set('r001', 'name', 'Z', 'Row 001', 1)]];
    foreach ([
        array_diff_key($base, ['mutationId' => 1]),
        array_merge($base, ['operations' => []]),
        array_merge($base, ['operations' => 'x']),
        array_merge($base, ['clientId' => 'bad id!']),
        array_merge($base, ['operations' => [5]]),
    ] as $i => $body) {
        $r = http('POST', url('/tables/' . T . '/mutations'), $body);
        check($r['status'] === 400 && $r['json']['code'] === 'bad_request', "case $i: " . $r['raw']);
    }
    same(info()['seq'], $S, 'nothing applied');
    $r = http('POST', url('/tables/' . T . '/mutations'), '{not json');
    check($r['status'] === 400, 'bad json');
});
test('50 too many operations', function () {
    $S = reset_fixture();
    $max = info()['limits']['maxOperations'];
    $ops = array_fill(0, $max + 1, set('r001', 'name', 'Z', 'Row 001', 1));
    $r = mut($ops);
    check($r['status'] === 413 && $r['json']['code'] === 'too_large', $r['raw']);
    same(info()['seq'], $S, 'nothing applied');
    $r = http('POST', url('/tables/' . T . '/mutations'), '{"x":"' . str_repeat('a', 1100000) . '"}');
    check($r['status'] === 413, 'body over 1 MiB');
});

echo "\nIdempotent replay\n";
test('51 replay returns the first result', function () {
    $S = reset_fixture();
    $ops = [['op' => 'add', 'key' => 'k-1', 'values' => ['name' => 'New']]];
    $first = mut($ops, 'replay', '1');
    $second = mut($ops, 'replay', '1');
    check($second['status'] === 200, 'status');
    same($second['json'], $first['json'], 'same body');
    same($second['raw'], $first['raw'], 'same bytes');
    same($second['json']['results'][0]['status'], 'applied', 'still applied');
    same(info()['seq'], $S + 1, 'seq');
    same(array_count_values(keys(block(0, 60)))['k-1'], 1, 'k-1 once');
});
test('52 replay of an all-rejected mutation', function () {
    reset_fixture();
    $ops = [set('zzz', 'name', 'x', null, 1)];
    $a = mut($ops, 'rej', '1');
    $b = mut($ops, 'rej', '1');
    same($b['json'], $a['json'], 'same');
    same($b['json']['seq'], null, 'seq null');
});
test('53 same id, different operations', function () {
    $S = reset_fixture();
    $a = mut([set('r001', 'name', 'One', 'Row 001', 1)], 'diff', '1');
    $b = mut([set('r002', 'name', 'Two', 'Row 002', 1)], 'diff', '1');
    same($b['json'], $a['json'], 'original result');
    same(keys(block(1, 2)), ['r002'], 'r002 key');
    same(block(1, 2)['json']['rows'][0]['values']['name'], 'Row 002', 'r002 untouched');
    same(info()['seq'], $S + 1, 'seq');
});
test('54 same id, other client', function () {
    $S = reset_fixture();
    mut([set('r001', 'name', 'One', 'Row 001', 1)], 'c-a', '1');
    $b = mut([set('r002', 'name', 'Two', 'Row 002', 1)], 'c-b', '1');
    same($b['json']['seq'], $S + 2, 'new mutation');
});
test('55 corrected resend', function () {
    $S = reset_fixture();
    $bad = http('POST', url('/tables/' . T . '/mutations'), ['type' => 'mutation', 'table' => T, 'clientId' => 'fix', 'mutationId' => '1', 'operations' => []]);
    same($bad['status'], 400, 'refused');
    $ok = mut([set('r001', 'name', 'Fixed', 'Row 001', 1)], 'fix', '1');
    same([$ok['status'], $ok['json']['seq']], [200, $S + 1], 'processed');
});

echo "\nChanges and resync\n";
test('56 one change', function () {
    $S = reset_fixture();
    mut([set('r001', 'name', 'Alpha', 'Row 001', 1)], 'kit', '27');
    $r = changes($S);
    $j = $r['json'];
    same([$j['type'], $j['since'], $j['seq'], $j['hasMore']], ['changes', $S, $S + 1, false], 'envelope');
    same(count($j['events']), 1, 'one event');
    $e = $j['events'][0];
    same([$e['type'], $e['seq'], $e['clientId'], $e['mutationId']], ['change', $S + 1, 'kit', '27'], 'event');
    same($e['entries'], [['kind' => 'update', 'key' => 'r001', 'version' => 2, 'fields' => ['name' => 'Alpha']]], 'entries');
    check(preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/', $e['at']) === 1, 'at');
});
test('57 three changes in order', function () {
    $S = reset_fixture();
    mut([set('r001', 'name', 'A', 'Row 001', 1)]);
    mut([['op' => 'add', 'key' => 'n1', 'values' => ['name' => 'N']], ['op' => 'move', 'key' => 'n1', 'afterKey' => null]]);
    mut([['op' => 'remove', 'key' => 'r002']]);
    $ev = changes($S)['json']['events'];
    same(array_map(fn($e) => $e['seq'], $ev), [$S + 1, $S + 2, $S + 3], 'seqs');
    same(array_map(fn($e) => array_map(fn($x) => $x['kind'], $e['entries']), $ev), [['update'], ['add', 'move'], ['remove']], 'kinds');
});
test('58 limit and hasMore', function () {
    $S = reset_fixture();
    for ($i = 0; $i < 3; $i++) {
        mut([set('r001', 'qty', 100 + $i, $i === 0 ? 1 : 99 + $i, 1)]);
    }
    $a = changes($S, '&limit=1')['json'];
    same([count($a['events']), $a['events'][0]['seq'], $a['hasMore'], $a['seq']], [1, $S + 1, true, $S + 1], 'first');
    $b = changes($S + 1, '&limit=1')['json'];
    same([$b['events'][0]['seq'], $b['hasMore']], [$S + 2, true], 'second');
    same(changes($S + 2, '&limit=1')['json']['hasMore'], false, 'last');
});
test('59 nothing new', function () {
    $S = reset_fixture();
    $t = microtime(true);
    $j = changes($S, '&wait=0')['json'];
    check(microtime(true) - $t < 2, 'slow');
    same([$j['events'], $j['seq'], $j['since']], [[], $S, $S], 'reply');
});
test('60 ahead', function () {
    $S = reset_fixture();
    same(changes($S + 1)['json'], ['type' => 'reset', 'table' => T, 'seq' => $S, 'reason' => 'ahead'], 'reset');
});
test('61 expired after fixture reset', function () {
    $S = reset_fixture();
    mut([set('r001', 'name', 'A', 'Row 001', 1)]);
    $before = info()['seq'];
    $after = reset_fixture();
    $j = changes($S)['json'];
    same([$j['type'], $j['reason']], ['reset', 'expired'], 'reset');
    check($after > $before, 'seq did not go down');
    same(changes($after)['json']['type'], 'changes', 'current seq is fine');
});
test('65 fixture reset raises seq by exactly 1', function () {
    reset_fixture();
    mut([set('r001', 'name', 'A', 'Row 001', 1)]);
    $before = info()['seq'];
    $after = reset_fixture();
    same($after, $before + 1, 'resetDone.seq');
    same(info()['seq'], $after, 'tableInfo.seq');
    $j = changes($before)['json'];
    same([$j['type'], $j['reason'], $j['seq']], ['reset', 'expired', $after], 'reset');
    same(changes($after)['json']['events'], [], 'no event recorded');
});
test('66 removed keys are retired until a fixture reset', function () {
    reset_fixture();
    same(code(mut([['op' => 'remove', 'key' => 'r003']])), 'applied', 'remove');
    same(code(mut([['op' => 'add', 'key' => 'r003', 'values' => (object) []]])), 'duplicate_key', 'retired');
    same(code(mut([['op' => 'add', 'key' => 'k-9', 'values' => (object) []], ['op' => 'remove', 'key' => 'k-9']])), 'applied', 'add k-9');
    same(code(mut([['op' => 'add', 'key' => 'k-9', 'values' => (object) []]])), 'duplicate_key', 'added then removed');
    reset_fixture();
    check(in_array('r003', keys(block(0, 50))), 'r003 is a seed row again');
    same(code(mut([['op' => 'add', 'key' => 'k-9', 'values' => (object) []]])), 'applied', 'k-9 free again');
    same(code(mut([['op' => 'add', 'key' => 'r003', 'values' => (object) []]])), 'duplicate_key', 'r003 exists');
});
test('66 server keys skip retired keys', function () {
    reset_fixture();
    $r = mut([['op' => 'add', 'key' => 'tmp:a', 'temporary' => true, 'values' => (object) []]]);
    $k = $r['json']['results'][0]['key'];
    mut([['op' => 'remove', 'key' => $k]]);
    reset_fixture();
    $r = mut([['op' => 'add', 'key' => 'tmp:a', 'temporary' => true, 'values' => (object) []]]);
    same($r['json']['results'][0]['key'], $k, 'counter restarts after reset');
});
test('67 tmp: keys no add created are unknown_row', function () {
    reset_fixture();
    $r = mut([
        set('tmp:zzz', 'name', 'x', null, 1),
        ['op' => 'remove', 'key' => 'tmp:zzz'],
        ['op' => 'move', 'key' => 'tmp:zzz', 'afterKey' => null],
        ['op' => 'move', 'key' => 'r001', 'afterKey' => 'tmp:zzz'],
    ]);
    same(array_map(fn($x) => $x['error']['code'] ?? '?', $r['json']['results']), ['unknown_row', 'unknown_row', 'unknown_row', 'unknown_row'], 'codes');
    same($r['json']['seq'], null, 'nothing applied');
});
test('62 bad query parameters', function () {
    foreach (['/changes', '/changes?since=-1', '/changes?since=abc', '/changes?since=0&limit=0', '/changes?since=0&wait=x', '/changes?since=1.5'] as $p) {
        $r = http('GET', url('/tables/' . T . $p));
        check($r['status'] === 400 && $r['json']['code'] === 'bad_request', "$p: " . $r['raw']);
    }
});
test('64 block seq follows the mutation', function () {
    reset_fixture();
    $m = mut([set('r001', 'name', 'A', 'Row 001', 1)]);
    same(block(0, 1)['json']['seq'], $m['json']['seq'], 'seq');
});
test('history is capped at 1000 events', function () {
    $S = reset_fixture();
    for ($i = 0; $i < 1010; $i++) {
        mut([['op' => 'move', 'key' => 'r001', 'afterKey' => null]], 'hist', (string) $i);
    }
    $now = info()['seq'];
    same(changes($S)['json']['reason'] ?? '', 'expired', 'oldest is gone');
    $j = changes($now - 1000)['json'];
    same($j['type'], 'changes', 'last 1000 stay');
    same(count($j['events']), 500, 'one reply holds at most maxChanges');
});
echo "\nGrouping\n";
function groups(array $extra, int $s = 0, int $e = 10): array
{
    $r = block($s, $e, $extra);
    check($r['status'] === 200, 'status ' . $r['status'] . ' ' . $r['raw']);
    same($r['json']['rows'], [], 'rows at a group level');
    return $r['json'];
}
function brief(array $j): array
{
    return array_map(fn($g) => [$g['key'], $g['count']], $j['groups']);
}
const BY_STATUS = ['groupColumns' => ['status']];
const GROUPS_BY_STATUS = [['closed', 15], ['held', 15], ['open', 15], [null, 5]];

test('69 groups with counts in order', function () {
    $S = reset_fixture();
    $j = groups(BY_STATUS);
    same($j['totalRows'], 4, 'totalRows');
    same($j['seq'], $S, 'seq');
    same(brief($j), GROUPS_BY_STATUS, 'groups');
    foreach ($j['groups'] as $g) {
        check(!array_key_exists('aggregates', $g), 'no aggregates member');
    }
});
test('70 groups follow a sort on the group column', function () {
    $keys = fn($sort) => array_map(fn($g) => $g['key'], groups(BY_STATUS + ['sortModel' => $sort])['groups']);
    same($keys([['colKey' => 'status', 'direction' => 'desc']]), ['open', 'held', 'closed', null], 'desc');
    same($keys([['colKey' => 'status', 'direction' => 'asc', 'nullsPosition' => 'first']]), [null, 'closed', 'held', 'open'], 'nulls first');
    same(brief(groups(BY_STATUS + ['sortModel' => [['colKey' => 'qty', 'direction' => 'desc']]])), GROUPS_BY_STATUS, 'other column');
});
test('71 groups are paged', function () {
    $j = groups(BY_STATUS, 1, 3);
    same(brief($j), [['held', 15], ['open', 15]], 'page');
    same($j['totalRows'], 4, 'totalRows');
    $j = groups(BY_STATUS, 10, 20);
    same([$j['groups'], $j['totalRows']], [[], 4], 'past the end');
});
test('72 boolean groups', function () {
    same(brief(groups(['groupColumns' => ['active']])), [[false, 25], [true, 25]], 'groups');
});
test('73 leaf rows of the innermost group', function () {
    $r = block(0, 50, BY_STATUS + ['groupKeys' => ['held']]);
    check(!array_key_exists('groups', $r['json']), 'no groups member');
    same($r['json']['totalRows'], 15, 'totalRows');
    same(count(keys($r)), 15, 'rows');
    check(isset($r['json']['rows'][0]['values']['name']), 'row object');
    same(keys(block(0, 3, BY_STATUS + ['groupKeys' => ['held'], 'sortModel' => [['colKey' => 'qty', 'direction' => 'desc']]])), ['r047', 'r044', 'r041'], 'sorted');
});
test('74 the null group', function () {
    $r = block(0, 50, BY_STATUS + ['groupKeys' => [null]]);
    same([$r['json']['totalRows'], keys($r)], [5, ['r010', 'r020', 'r030', 'r040', 'r050']], 'null group');
});
test('75 two levels', function () {
    $two = ['groupColumns' => ['status', 'active']];
    same(brief(groups($two)), GROUPS_BY_STATUS, 'level 0');
    same(brief(groups($two + ['groupKeys' => ['open']])), [[false, 7], [true, 8]], 'level 1');
    $r = block(0, 50, $two + ['groupKeys' => ['open', true]]);
    same([$r['json']['totalRows'], keys($r)], [8, ['r003', 'r009', 'r015', 'r021', 'r027', 'r033', 'r039', 'r045']], 'leaf');
});
test('76 filters apply at every level', function () {
    $f = [f('active', 'equals', true)];
    $j = groups(BY_STATUS + ['filters' => $f]);
    same(brief($j), [['closed', 9], ['held', 8], ['open', 8]], 'groups');
    same($j['totalRows'], 3, 'totalRows');
    same(block(0, 50, BY_STATUS + ['filters' => $f, 'groupKeys' => ['held']])['json']['totalRows'], 8, 'leaf');
});
test('77 quick search at the group level', function () {
    same(brief(groups(BY_STATUS + ['quickSearch' => 'held'])), [['held', 15]], 'groups');
});
test('78 aggregates', function () {
    $a = groups(BY_STATUS + ['aggregates' => [
        ['colKey' => 'qty', 'fn' => 'sum'], ['colKey' => 'amount', 'fn' => 'max'], ['colKey' => 'due', 'fn' => 'count'],
    ]])['groups'];
    same($a[0]['aggregates'], ['qty' => 375, 'amount' => 122.5, 'due' => 15], 'closed');
    same($a[3]['aggregates'], ['qty' => 150, 'amount' => 125, 'due' => 5], 'null group');
    $b = groups(BY_STATUS + ['aggregates' => [['colKey' => 'qty', 'fn' => 'avg'], ['colKey' => 'due', 'fn' => 'min']]])['groups'];
    same($b[0]['aggregates'], ['qty' => 25, 'due' => '2026-03-01'], 'avg and min');
});
test('78 aggregates are null where no cell is eligible and count skips empty text', function () {
    $r = groups(BY_STATUS + ['filters' => [f('status', 'equals', 'open')], 'aggregates' => [['colKey' => 'code', 'fn' => 'count']]]);
    same($r['groups'][0]['aggregates'], ['code' => 15], 'count');
    mut([['op' => 'add', 'key' => 'k-agg', 'values' => ['status' => 'held']]]);
    $g = groups(BY_STATUS + ['filters' => [f('status', 'equals', 'held')], 'aggregates' => [['colKey' => 'qty', 'fn' => 'sum'], ['colKey' => 'name', 'fn' => 'count']]]);
    same($g['groups'][0]['count'], 16, 'count');
    same($g['groups'][0]['aggregates']['name'], 15, 'empty name is not counted');
    reset_fixture();
});
test('79 bad aggregates', function () {
    $bad = [
        [['colKey' => 'qty', 'fn' => 'median']],
        [['colKey' => 'name', 'fn' => 'sum']],
        [['colKey' => 'name', 'fn' => 'min']],
        [['colKey' => 'active', 'fn' => 'max']],
        [['colKey' => 'nope', 'fn' => 'count']],
        [['colKey' => 'qty', 'fn' => 'sum'], ['colKey' => 'qty', 'fn' => 'max']],
        'qty',
        ["x"],
    ];
    foreach ($bad as $i => $a) {
        same(block(0, 10, BY_STATUS + ['aggregates' => $a])['status'], 400, "case $i");
    }
});
test('80 bad group paths', function () {
    $bad = [
        BY_STATUS + ['groupKeys' => ['open', true]],
        BY_STATUS + ['groupKeys' => 'open'],
        BY_STATUS + ['groupKeys' => [5]],
        BY_STATUS + ['groupKeys' => ['']],
        ['groupKeys' => ['open']],
        ['groupColumns' => ['active'], 'groupKeys' => ['true']],
        ['groupColumns' => 'status'],
    ];
    foreach ($bad as $i => $extra) {
        same(block(0, 10, $extra)['status'], 400, "case $i");
    }
});
test('81 a path that names no group', function () {
    $two = ['groupColumns' => ['status', 'active']];
    $g = groups($two + ['groupKeys' => ['nonesuch']]);
    same([$g['groups'], $g['totalRows']], [[], 0], 'groups');
    $l = block(0, 10, $two + ['groupKeys' => ['nonesuch', true]]);
    same([keys($l), $l['json']['totalRows']], [[], 0], 'leaf');
});
test('82 counts follow set, add and remove', function () {
    $S = reset_fixture();
    mut([set('r001', 'status', 'open', 'closed', 1)]);
    $j = groups(BY_STATUS);
    same([brief($j), $j['seq']], [[['closed', 14], ['held', 15], ['open', 16], [null, 5]], $S + 1], 'set');
    mut([['op' => 'add', 'key' => 'k-1', 'values' => ['status' => 'held']]]);
    same(brief(groups(BY_STATUS)), [['closed', 14], ['held', 16], ['open', 16], [null, 5]], 'add');
    mut([['op' => 'remove', 'key' => 'r003']]);
    same(brief(groups(BY_STATUS)), [['closed', 14], ['held', 16], ['open', 15], [null, 5]], 'remove');
    same(block(0, 50, BY_STATUS + ['groupKeys' => ['open']])['json']['totalRows'], 15, 'leaf total');
    reset_fixture();
});
test('83 counts equal leaf totals', function () {
    $j = groups(BY_STATUS);
    same(array_sum(array_map(fn($g) => $g['count'], $j['groups'])), 50, 'sum');
    foreach ($j['groups'] as $g) {
        same(block(0, 50, BY_STATUS + ['groupKeys' => [$g['key']]])['json']['totalRows'], $g['count'], 'leaf ' . json_encode($g['key']));
    }
});
test('group values and quotes are bound, not pasted into SQL', function () {
    $r = block(0, 50, BY_STATUS + ['groupKeys' => ["x' OR '1'='1"]]);
    same([$r['status'], $r['json']['totalRows']], [200, 0], 'no match');
    same(block(0, 50, ['groupColumns' => ['status"; DROP TABLE cg_meta; --']])['status'], 400, 'column key');
    check(isset(info()['seq']), 'still serving');
});
test('CORS preflight', function () {
    $r = http('OPTIONS', url('/tables/' . T . '/mutations'));
    check($r['status'] === 204, 'status');
    check(stripos($r['headers']['access-control-allow-headers'] ?? '', 'Cobalt-Protocol') !== false, 'headers');
});
test('SSE is off by default', function () {
    check(http('GET', url('/tables/' . T . '/events?since=0'))['status'] === 404, 'status');
});

proc_terminate($proc);

echo "\nServer B: four workers, long polling and SSE\n";
[$procB, $base] = start_server($root, "$tmp/b.sqlite", ['PHP_CLI_SERVER_WORKERS' => '4', 'CG_SSE' => '1']);
echo "Server B at $base\n";

test('63 long poll waits, then replies empty', function () {
    $S = reset_fixture();
    $j = info();
    same($j['limits']['maxWait'], 25, 'on by default with several workers');
    check($j['features']['longPoll'] === true, 'long poll is on');
    $t = microtime(true);
    $r = changes($S, '&wait=2')['json'];
    $d = microtime(true) - $t;
    check($d >= 1.5 && $d <= 5, "took $d s");
    same($r['events'], [], 'events');
});
test('63 long poll wakes on a mutation', function () {
    $S = reset_fixture();
    $mh = curl_multi_init();
    $ch = curl_init(url('/tables/' . T . "/changes?since=$S&wait=5"));
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true]);
    curl_multi_add_handle($mh, $ch);
    $start = microtime(true);
    $mutated = false;
    do {
        curl_multi_exec($mh, $running);
        if (!$mutated && microtime(true) - $start > 0.5) {
            mut([set('r001', 'name', 'Wake', 'Row 001', 1)]);
            $mutated = true;
        }
        curl_multi_select($mh, 0.05);
    } while ($running > 0);
    $d = microtime(true) - $start;
    $r = parse_response($ch, (string) curl_multi_getcontent($ch));
    check($d < 3, "replied after $d s");
    same(count($r['json']['events']), 1, 'one event');
    same($r['json']['events'][0]['seq'], $S + 1, 'seq');
});
test('concurrent mutations keep seq contiguous', function () {
    $S = reset_fixture();
    $mh = curl_multi_init();
    $handles = [];
    $n = 24;
    for ($i = 1; $i <= $n; $i++) {
        $ch = curl_init(url('/tables/' . T . '/mutations'));
        $key = sprintf('r%03d', $i);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true, CURLOPT_POST => true,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_POSTFIELDS => json_encode(['type' => 'mutation', 'table' => T, 'clientId' => "par-$i", 'mutationId' => '1', 'operations' => [
                set($key, 'qty', 1000 + $i, $i, 1),
                ['op' => 'add', 'key' => "par-add-$i", 'values' => ['name' => "P$i"]],
            ]]),
        ]);
        curl_multi_add_handle($mh, $ch);
        $handles[$i] = $ch;
    }
    do {
        curl_multi_exec($mh, $running);
        curl_multi_select($mh, 0.05);
    } while ($running > 0);
    $seqs = [];
    foreach ($handles as $ch) {
        $r = parse_response($ch, (string) curl_multi_getcontent($ch));
        check($r['status'] === 200, 'status ' . $r['status'] . ' ' . $r['raw']);
        $seqs[] = $r['json']['seq'];
    }
    sort($seqs);
    same($seqs, range($S + 1, $S + $n), 'distinct, contiguous seqs');
    $ev = changes($S)['json']['events'];
    same(array_map(fn($e) => $e['seq'], $ev), range($S + 1, $S + $n), 'events in order');
    same(info()['seq'], $S + $n, 'tableInfo seq');
    same(block(0, 1)['json']['totalRows'], 50 + $n, 'rows');
});
test('concurrent duplicates apply once', function () {
    $S = reset_fixture();
    $mh = curl_multi_init();
    $handles = [];
    for ($i = 0; $i < 8; $i++) {
        $ch = curl_init(url('/tables/' . T . '/mutations'));
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true, CURLOPT_POST => true,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_POSTFIELDS => json_encode(['type' => 'mutation', 'table' => T, 'clientId' => 'twin', 'mutationId' => '1', 'operations' => [['op' => 'add', 'key' => 'twin-row', 'values' => (object) []]]]),
        ]);
        curl_multi_add_handle($mh, $ch);
        $handles[] = $ch;
    }
    do {
        curl_multi_exec($mh, $running);
        curl_multi_select($mh, 0.05);
    } while ($running > 0);
    $bodies = [];
    foreach ($handles as $ch) {
        $bodies[] = parse_response($ch, (string) curl_multi_getcontent($ch))['raw'];
    }
    same(count(array_unique($bodies)), 1, 'one result for all');
    same(info()['seq'], $S + 1, 'seq moved once');
});
test('68 a held long poll answers reset when a reset happens during the wait', function () {
    $S = reset_fixture();
    $mh = curl_multi_init();
    $ch = curl_init(url('/tables/' . T . "/changes?since=$S&wait=5"));
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true]);
    curl_multi_add_handle($mh, $ch);
    $start = microtime(true);
    do {
        curl_multi_exec($mh, $running);
        usleep(10000);
    } while (microtime(true) - $start < 0.5);
    $after = reset_fixture();
    do {
        curl_multi_exec($mh, $running);
        curl_multi_select($mh, 0.1);
    } while ($running);
    $r = parse_response($ch, (string) curl_multi_getcontent($ch));
    check(microtime(true) - $start < 4, 'replied early');
    same([$r['json']['type'], $r['json']['reason'], $r['json']['seq']], ['reset', 'expired', $after], 'reply');
});
test('SSE streams a change and a heartbeat shape', function () {
    $S = reset_fixture();
    check(info()['features']['sse'] === true, 'feature flag');
    $u = parse_url($GLOBALS['base']);
    $sock = stream_socket_client("tcp://{$u['host']}:{$u['port']}", $en, $es, 5);
    fwrite($sock, "GET /tables/" . T . "/events?since=$S HTTP/1.1\r\nHost: x\r\nAccept: text/event-stream\r\n\r\n");
    stream_set_timeout($sock, 1);
    mut([set('r001', 'name', 'Live', 'Row 001', 1)]);
    $buf = '';
    $deadline = microtime(true) + 6;
    while (microtime(true) < $deadline && !str_contains($buf, "event: change")) {
        $buf .= (string) fread($sock, 4096);
    }
    fclose($sock);
    check(stripos($buf, 'content-type: text/event-stream') !== false, 'content type');
    check(str_contains($buf, "retry: 3000"), 'retry');
    check(str_contains($buf, "event: change\nid: " . ($S + 1) . "\ndata: {\"type\":\"change\""), 'change event: ' . $buf);
    $s2 = reset_fixture();
    $r = http('GET', url('/tables/' . T . '/events'));
    same($r['status'], 400, 'since is required');
});
test('SSE sends reset when behind', function () {
    $S = reset_fixture();
    mut([set('r001', 'name', 'A', 'Row 001', 1)]);
    reset_fixture();
    $u = parse_url($GLOBALS['base']);
    $sock = stream_socket_client("tcp://{$u['host']}:{$u['port']}", $en, $es, 5);
    fwrite($sock, "GET /tables/" . T . "/events?since=$S HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");
    stream_set_timeout($sock, 5);
    $buf = '';
    while (!feof($sock)) {
        $chunk = fread($sock, 4096);
        if ($chunk === '' || $chunk === false) {
            break;
        }
        $buf .= $chunk;
    }
    fclose($sock);
    check(str_contains($buf, 'event: reset') && str_contains($buf, '"reason":"expired"'), $buf);
});
test('SSE sends reset when a reset happens while it is open', function () {
    $S = reset_fixture();
    $u = parse_url($GLOBALS['base']);
    $sock = stream_socket_client("tcp://{$u['host']}:{$u['port']}", $en, $es, 5);
    fwrite($sock, "GET /tables/" . T . "/events?since=$S HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");
    stream_set_timeout($sock, 5);
    $buf = '';
    $deadline = microtime(true) + 3;
    while (!str_contains($buf, 'retry:') && microtime(true) < $deadline) {
        $buf .= (string) fread($sock, 4096);
    }
    usleep(500000);
    reset_fixture();
    while (!feof($sock)) {
        $chunk = fread($sock, 4096);
        if ($chunk === '' || $chunk === false) {
            break;
        }
        $buf .= $chunk;
    }
    fclose($sock);
    check(str_contains($buf, 'event: reset') && str_contains($buf, '"reason":"expired"'), $buf);
});

proc_terminate($procB);

echo "\nServer D: one worker, long polling asked for but not allowed\n";
[$procD, $base] = start_server($root, "$tmp/d.sqlite", ['PHP_CLI_SERVER_WORKERS' => '1', 'CG_MAX_WAIT' => '5']);
test('long poll stays off with one worker', function () {
    $j = info();
    same([$j['limits']['maxWait'], $j['features']['longPoll']], [0, false], 'limits and flag');
});
proc_terminate($procD);

echo "\nServer E: database file from the earlier version\n";
$legacy = "$tmp/e.sqlite";
[$procE, $base] = start_server($root, $legacy, []);
info();
proc_terminate($procE);
$pdo = new PDO('sqlite:' . $legacy);
$pdo->exec('DROP TABLE cg_removed');
$pdo = null;
[$procE, $base] = start_server($root, $legacy, []);
test('66 an old database file gets the removed-keys table', function () {
    reset_fixture();
    same(code(mut([['op' => 'remove', 'key' => 'r003']])), 'applied', 'remove');
    same(code(mut([['op' => 'add', 'key' => 'r003', 'values' => (object) []]])), 'duplicate_key', 'retired');
});
proc_terminate($procE);

echo "\nServer C: bearer token\n";
[$procC, $base] = start_server($root, "$tmp/c.sqlite", ['CG_TOKEN' => 'secret']);
test('token is required', function () {
    $r = http('GET', url('/tables/' . T));
    check($r['status'] === 401 && $r['json']['code'] === 'unauthorized', $r['raw']);
    check(http('GET', url('/tables/' . T), null, ['Authorization' => 'Bearer wrong'])['status'] === 401, 'wrong token');
    check(http('GET', url('/tables/' . T), null, ['Authorization' => 'Bearer secret'])['status'] === 200, 'right token');
});
test('no CORS headers when a token is set and no origin is given', function () {
    $r = http('OPTIONS', url('/tables/' . T . '/mutations'));
    check($r['status'] === 204, 'status');
    check(!isset($r['headers']['access-control-allow-origin']), 'preflight origin');
    check(!isset($r['headers']['access-control-allow-headers']), 'preflight headers');
    $g = http('GET', url('/tables/' . T), null, ['Authorization' => 'Bearer secret']);
    check(!isset($g['headers']['access-control-allow-origin']), 'reply origin');
});
proc_terminate($procC);

echo "\nServer C2: bearer token and one allowed origin\n";
[$procC2, $base] = start_server($root, "$tmp/c2.sqlite", ['CG_TOKEN' => 'secret', 'CG_CORS_ORIGIN' => 'https://app.example']);
test('CORS only for the named origin', function () {
    $r = http('OPTIONS', url('/tables/' . T . '/mutations'));
    same($r['headers']['access-control-allow-origin'] ?? null, 'https://app.example', 'origin');
    $g = http('GET', url('/tables/' . T), null, ['Authorization' => 'Bearer secret']);
    same($g['headers']['access-control-allow-origin'] ?? null, 'https://app.example', 'reply origin');
});
proc_terminate($procC2);

foreach (glob("$tmp/*") ?: [] as $file) {
    @unlink($file);
}
@rmdir($tmp);

echo "\n$passed passed, " . count($failures) . " failed\n";
foreach ($failures as $f) {
    echo "  - $f\n";
}
exit($failures ? 1 : 0);
