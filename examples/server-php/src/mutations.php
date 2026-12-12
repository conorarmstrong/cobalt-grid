<?php
declare(strict_types=1);

/* The mutation endpoint: one transaction per mutation, one change event, one stored result. */

const CG_ID_PATTERN = '/^[A-Za-z0-9._:-]{1,64}$/D';

function cg_values_equal(mixed $a, mixed $b): bool
{
    if ($a === null || $b === null) {
        return $a === $b;
    }
    if ((is_int($a) || is_float($a)) && (is_int($b) || is_float($b))) {
        return $a == $b;
    }
    return $a === $b;
}

/** Checks a value against its column. Returns an error message, or null and the stored form. */
function cg_validate(array $col, mixed $v, mixed &$stored): ?string
{
    $stored = $v;
    if ($v === null) {
        return $col['nullable'] ? null : "{$col['key']} cannot be empty";
    }
    if (!cg_type_ok($col, $v)) {
        return "{$col['key']} needs a {$col['type']} value";
    }
    if ($col['type'] === 'text') {
        if (isset($col['maxLength']) && mb_strlen($v, 'UTF-8') > $col['maxLength']) {
            return "{$col['key']} is over {$col['maxLength']} characters";
        }
        if (isset($col['enum']) && !in_array($v, $col['enum'], true)) {
            return "{$col['key']} must be one of: " . implode(', ', $col['enum']);
        }
    }
    if ($col['type'] === 'number') {
        if (!empty($col['integer'])) {
            if (is_float($v) && floor($v) !== $v) {
                return "{$col['key']} must be a whole number";
            }
            $stored = (int) $v;
        }
        if ((isset($col['min']) && $v < $col['min']) || (isset($col['max']) && $v > $col['max'])) {
            return "{$col['key']} is out of range";
        }
    }
    return null;
}

function cg_fetch_row(PDO $pdo, array $t, string $key): ?array
{
    $row = cg_query($pdo, 'SELECT ' . cg_select_list($t) . ' FROM "' . $t['sql'] . '" WHERE rowkey = ?', [$key])->fetch();
    return $row === false ? null : $row;
}

/** The key of the row directly before the given position, or null when first. */
function cg_key_before(PDO $pdo, array $t, int $ord): ?string
{
    $k = cg_query($pdo, 'SELECT rowkey FROM "' . $t['sql'] . '" WHERE ord < ? ORDER BY ord DESC LIMIT 1', [$ord])->fetchColumn();
    return $k === false ? null : (string) $k;
}

/** Finds a free natural-order position. 'after' shifts later rows up by one. */
function cg_place(PDO $pdo, array $t, string $mode, ?int $afterOrd, string $exclude): int
{
    $tbl = '"' . $t['sql'] . '"';
    if ($mode === 'after') {
        cg_query($pdo, "UPDATE $tbl SET ord = ord + 1 WHERE ord > ? AND rowkey <> ?", [$afterOrd, $exclude]);
        return $afterOrd + 1;
    }
    if ($mode === 'start') {
        return (int) cg_query($pdo, "SELECT COALESCE(MIN(ord), 1) - 1 FROM $tbl WHERE rowkey <> ?", [$exclude])->fetchColumn();
    }
    return (int) cg_query($pdo, "SELECT COALESCE(MAX(ord), 0) + 1 FROM $tbl WHERE rowkey <> ?", [$exclude])->fetchColumn();
}

function cg_rejected(int $i, string $op, string $key, string $code, string $message, ?string $column = null, ?array $current = null, ?string $tempKey = null): array
{
    $r = ['index' => $i, 'op' => $op, 'status' => 'rejected', 'key' => $key];
    if ($tempKey !== null) {
        $r['tempKey'] = $tempKey;
    }
    $error = ['code' => $code, 'message' => $message];
    if ($column !== null) {
        $error['column'] = $column;
    }
    $r['error'] = $error;
    if ($current !== null) {
        $r['current'] = $current;
    }
    return $r;
}

/** A key as the row key it means: a temporary key made earlier in this mutation maps to its real key. */
function cg_resolve(array $cx, string $key): ?string
{
    if (str_starts_with($key, 'tmp:')) {
        return $cx['temp'][$key] ?? null;
    }
    return $key;
}

function cg_is_scalar_or_null(mixed $v): bool
{
    return $v === null || is_scalar($v);
}

/**
 * Applies one operation. Returns [result, entry or null].
 * $cx holds the table, the connection, the temporary key map and the next free key number.
 */
function cg_apply_op(array &$cx, int $i, stdClass $op): array
{
    $t = $cx['t'];
    $pdo = $cx['pdo'];
    $name = is_string($op->op ?? null) ? $op->op : '';
    $key = is_string($op->key ?? null) ? $op->key : '';
    $isTemp = $name === 'add' && ($op->temporary ?? null) === true;
    $tk = $isTemp ? $key : null;
    $rej = fn(string $code, string $msg, ?string $col = null, ?array $cur = null) =>
        [cg_rejected($i, $name, $key, $code, $msg, $col, $cur, $tk), null];

    // 1. Shape.
    if (!in_array($name, ['set', 'add', 'remove', 'move'], true) || !is_string($op->key ?? null)) {
        return $rej('bad_request', 'Unknown op or missing key');
    }
    $hasBase = property_exists($op, 'baseVersion');
    if ($hasBase && !cg_is_uint($op->baseVersion)) {
        return $rej('bad_request', 'baseVersion must be a whole number');
    }
    $base = $hasBase ? (int) $op->baseVersion : null;
    if ($name === 'set') {
        if (!is_string($op->column ?? null) || !property_exists($op, 'value') || !property_exists($op, 'before')
            || !cg_is_scalar_or_null($op->value) || !cg_is_scalar_or_null($op->before) || $base === null) {
            return $rej('bad_request', 'set needs column, value, before and baseVersion');
        }
    } elseif ($name === 'add') {
        if (!($op->values ?? null) instanceof stdClass
            || (property_exists($op, 'temporary') && !is_bool($op->temporary))
            || (property_exists($op, 'afterKey') && $op->afterKey !== null && !is_string($op->afterKey))) {
            return $rej('bad_request', 'add needs a values object');
        }
    } elseif ($name === 'move') {
        if (!property_exists($op, 'afterKey') || ($op->afterKey !== null && !is_string($op->afterKey))) {
            return $rej('bad_request', 'move needs afterKey');
        }
    }

    // 2. Columns are visible.
    $addValues = [];
    if ($name === 'set') {
        if (!isset($t['byKey'][$op->column])) {
            return $rej('bad_request', 'Unknown column', $op->column);
        }
    } elseif ($name === 'add') {
        foreach (get_object_vars($op->values) as $k => $v) {
            $k = (string) $k;
            if (!isset($t['byKey'][$k])) {
                return $rej('bad_request', 'Unknown column', $k);
            }
            $addValues[$k] = $v;
        }
    }

    // 3. Key is well formed.
    $len = mb_strlen($key, 'UTF-8');
    if ($name === 'add') {
        if ($isTemp) {
            if (!str_starts_with($key, 'tmp:') || $len < 5 || $len > 256) {
                return $rej('bad_request', 'A temporary key is tmp: followed by 1 to 252 characters');
            }
            if ($t['keyMode'] === 'client') {
                return $rej('bad_request', 'This table does not accept temporary keys');
            }
            if (isset($cx['usedTemp'][$key])) {
                return $rej('bad_request', 'A temporary key cannot be reused in one mutation');
            }
            $cx['usedTemp'][$key] = true;
        } else {
            if (str_starts_with($key, 'tmp:') || $len < 1 || $len > 256) {
                return $rej('bad_request', 'A client key is 1 to 256 characters and does not start with tmp:');
            }
            if ($t['keyMode'] === 'server') {
                return $rej('bad_request', 'This table needs temporary keys');
            }
        }
    } elseif ($len < 1 || $len > 256) {
        return $rej('bad_request', 'A key is 1 to 256 characters');
    }
    if ($name === 'move' && $op->afterKey !== null) {
        $self = cg_resolve($cx, $key);
        if ($op->afterKey === $key || ($self !== null && cg_resolve($cx, $op->afterKey) === $self)) {
                return $rej('bad_request', 'afterKey cannot be the moved key');
        }
    }

    // 4. Permission.
    if ($name === 'set' && !$t['byKey'][$op->column]['editable']) {
        return $rej('forbidden', 'Column is read-only', $op->column);
    }
    if ($name === 'add') {
        foreach (array_keys($addValues) as $k) {
            if (!$t['byKey'][(string) $k]['editable']) {
                return $rej('forbidden', 'Column is read-only', (string) $k);
            }
        }
    }

    // 5. The row exists. A tmp: key that no accepted add made earlier in this mutation resolves to
    // nothing, so it fails here with unknown_row.
    $row = null;
    $real = $key;
    if ($name !== 'add') {
        $real = cg_resolve($cx, $key);
        $row = $real === null ? null : cg_fetch_row($pdo, $t, $real);
        if ($row === null) {
            return $rej('unknown_row', 'No such row');
        }
        if ($name === 'move' && $op->afterKey !== null) {
            $ar = cg_resolve($cx, $op->afterKey);
            if ($ar === null || cg_fetch_row($pdo, $t, $ar) === null) {
                return $rej('unknown_row', 'No row for afterKey');
            }
        }
    }

    // 6. No duplicate key.
    if ($name === 'add' && !$isTemp && (cg_fetch_row($pdo, $t, $key) !== null || cg_key_retired($pdo, $t['name'], $key))) {
        return $rej('duplicate_key', 'A row with this key exists, or had it and was removed');
    }

    // 7. Values suit their columns.
    $stored = [];
    if ($name === 'set') {
        $col = $t['byKey'][$op->column];
        $err = cg_validate($col, $op->value, $stored[$col['key']]);
        if ($err !== null) {
            return $rej('validation_failed', $err, $col['key']);
        }
    } elseif ($name === 'add') {
        foreach ($addValues as $k => $v) {
            $err = cg_validate($t['byKey'][$k], $v, $stored[$k]);
            if ($err !== null) {
                return $rej('validation_failed', $err, $k);
            }
        }
    }

    // 8. Version check.
    $tbl = '"' . $t['sql'] . '"';
    if ($name === 'set') {
        if ((int) $row['version'] !== $base) {
            $col = $t['byKey'][$op->column];
            $currentCell = cg_from_db($col, $row[$col['sql']]);
            if (!cg_values_equal($currentCell, $op->before)) {
                return $rej('version_conflict', "{$col['key']} was changed by someone else", $col['key'], [
                    'version' => (int) $row['version'],
                    'values' => cg_row_values($t, $row),
                ]);
            }
        }
    } elseif (($name === 'remove' || $name === 'move') && $base !== null && (int) $row['version'] !== $base) {
        return $rej('version_conflict', 'The row changed since baseVersion', null, [
            'version' => (int) $row['version'],
            'values' => cg_row_values($t, $row),
        ]);
    }

    // Apply.
    if ($name === 'set') {
        $col = $t['byKey'][$op->column];
        cg_query($pdo, "UPDATE $tbl SET \"{$col['sql']}\" = ?, version = version + 1 WHERE rowkey = ?", [cg_to_db($col, $stored[$col['key']]), $real]);
        $version = (int) $row['version'] + 1;
        $value = $stored[$col['key']];
        return [
            ['index' => $i, 'op' => 'set', 'status' => 'applied', 'key' => $real, 'version' => $version, 'value' => $value],
            ['kind' => 'update', 'key' => $real, 'version' => $version, 'fields' => [$col['key'] => $value]],
        ];
    }

    if ($name === 'remove') {
        cg_query($pdo, "DELETE FROM $tbl WHERE rowkey = ?", [$real]);
        cg_query($pdo, 'INSERT OR IGNORE INTO cg_removed (tbl, rowkey) VALUES (?, ?)', [$t['name'], $real]);
        return [
            ['index' => $i, 'op' => 'remove', 'status' => 'applied', 'key' => $real],
            ['kind' => 'remove', 'key' => $real],
        ];
    }

    if ($name === 'move') {
        if ($op->afterKey === null) {
            $ord = cg_place($pdo, $t, 'start', null, $real);
        } else {
            $after = cg_fetch_row($pdo, $t, (string) cg_resolve($cx, $op->afterKey));
            $ord = cg_place($pdo, $t, 'after', (int) $after['ord'], $real);
        }
        cg_query($pdo, "UPDATE $tbl SET ord = ?, version = version + 1 WHERE rowkey = ?", [$ord, $real]);
        $version = (int) $row['version'] + 1;
        $before = cg_key_before($pdo, $t, $ord);
        return [
            ['index' => $i, 'op' => 'move', 'status' => 'applied', 'key' => $real, 'version' => $version, 'afterKey' => $before],
            ['kind' => 'move', 'key' => $real, 'version' => $version, 'afterKey' => $before],
        ];
    }

    // add
    if ($isTemp) {
        do {
            $real = (string) $cx['nextKey']++;
        } while (cg_fetch_row($pdo, $t, $real) !== null || cg_key_retired($pdo, $t['name'], $real));
        $cx['temp'][$key] = $real;
    }
    $hint = $op->afterKey ?? null;
    $afterRow = null;
    if (property_exists($op, 'afterKey') && $hint !== null) {
        $ar = cg_resolve($cx, $hint);
        $afterRow = $ar === null ? null : cg_fetch_row($pdo, $t, $ar);
    }
    if (!property_exists($op, 'afterKey') || ($hint !== null && $afterRow === null)) {
        $ord = cg_place($pdo, $t, 'end', null, '');
    } elseif ($hint === null) {
        $ord = cg_place($pdo, $t, 'start', null, '');
    } else {
        $ord = cg_place($pdo, $t, 'after', (int) $afterRow['ord'], '');
    }
    $names = ['rowkey', 'ord', 'version'];
    $args = [$real, $ord, 1];
    foreach ($t['columns'] as $c) {
        $names[] = '"' . $c['sql'] . '"';
        $args[] = array_key_exists($c['key'], $stored) ? cg_to_db($c, $stored[$c['key']]) : null;
    }
    cg_query($pdo, "INSERT INTO $tbl (" . implode(', ', $names) . ') VALUES (' . implode(', ', array_fill(0, count($names), '?')) . ')', $args);
    $values = [];
    foreach ($t['columns'] as $c) {
        $values[$c['key']] = array_key_exists($c['key'], $stored) ? $stored[$c['key']] : null;
    }
    $before = cg_key_before($pdo, $t, $ord);
    $result = ['index' => $i, 'op' => 'add', 'status' => 'applied', 'key' => $real];
    $entry = ['kind' => 'add', 'key' => $real];
    if ($isTemp) {
        $result['tempKey'] = $key;
        $entry['tempKey'] = $key;
    }
    $result += ['version' => 1, 'values' => $values, 'afterKey' => $before];
    $entry += ['version' => 1, 'values' => $values, 'afterKey' => $before];
    return [$result, $entry];
}

function cg_mutation(array $t, string $body): string
{
    $s = cg_settings();
    $m = cg_decode_object($body);
    if (($m->type ?? null) !== 'mutation') {
        throw cg_bad("type must be 'mutation'");
    }
    if (($m->table ?? null) !== $t['name']) {
        throw cg_bad('table does not match the path');
    }
    foreach (['clientId', 'mutationId'] as $f) {
        if (!is_string($m->$f ?? null) || !preg_match(CG_ID_PATTERN, $m->$f)) {
            throw cg_bad("$f is missing or malformed");
        }
    }
    $clientId = $m->clientId;
    $mutationId = $m->mutationId;

    $pdo = cg_db();
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        // 1. Replay.
        $stored = cg_query($pdo, 'SELECT result FROM cg_results WHERE tbl = ? AND client_id = ? AND mutation_id = ?', [$t['name'], $clientId, $mutationId])->fetchColumn();
        if ($stored !== false) {
            $pdo->exec('COMMIT');
            return (string) $stored;
        }

        // 2. Envelope.
        if (!isset($m->operations) || !is_array($m->operations) || count($m->operations) === 0) {
            throw cg_bad('operations must be a non-empty array');
        }
        if (count($m->operations) > $s['maxOperations']) {
            throw new HttpError(413, 'too_large', 'A mutation holds at most ' . $s['maxOperations'] . ' operations');
        }
        foreach ($m->operations as $op) {
            if (!$op instanceof stdClass) {
                throw cg_bad('Each operation must be an object');
            }
        }

        // 3. Operations.
        $meta = cg_meta($pdo, $t['name']);
        $cx = ['t' => $t, 'pdo' => $pdo, 'temp' => [], 'usedTemp' => [], 'nextKey' => $meta['next_key']];
        $results = [];
        $entries = [];
        foreach ($m->operations as $i => $op) {
            [$result, $entry] = cg_apply_op($cx, $i, $op);
            $results[] = $result;
            if ($entry !== null) {
                $entries[] = $entry;
            }
        }

        // 4. One change for the accepted operations.
        $seq = null;
        if ($entries) {
            $seq = $meta['seq'] + 1;
            $event = cg_json([
                'type' => 'change',
                'table' => $t['name'],
                'seq' => $seq,
                'clientId' => $clientId,
                'mutationId' => $mutationId,
                'at' => cg_now_iso(),
                'entries' => $entries,
            ]);
            cg_query($pdo, 'INSERT INTO cg_changes (tbl, seq, event) VALUES (?, ?, ?)', [$t['name'], $seq, $event]);
            $retained = max($meta['retained_from'], $seq - $s['history']);
            cg_query($pdo, 'UPDATE cg_meta SET seq = ?, retained_from = ?, next_key = ? WHERE tbl = ?', [$seq, $retained, $cx['nextKey'], $t['name']]);
            cg_query($pdo, 'DELETE FROM cg_changes WHERE tbl = ? AND seq <= ?', [$t['name'], $retained]);
        }

        // 5. Store the result.
        $json = cg_json([
            'type' => 'mutationResult',
            'table' => $t['name'],
            'clientId' => $clientId,
            'mutationId' => $mutationId,
            'seq' => $seq,
            'results' => $results,
        ]);
        cg_query($pdo, 'INSERT INTO cg_results (tbl, client_id, mutation_id, result, created) VALUES (?, ?, ?, ?, ?)', [$t['name'], $clientId, $mutationId, $json, time()]);
        if (random_int(1, 50) === 1) {
            cg_query($pdo, 'DELETE FROM cg_results WHERE created < ?', [time() - 3 * 86400]);
        }
        $pdo->exec('COMMIT');
        return $json;
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->exec('ROLLBACK');
        }
        throw $e;
    }
}
