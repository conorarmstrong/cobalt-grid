<?php
declare(strict_types=1);

/* Changes since N, long polling, the optional SSE stream and the fixture reset. */

/**
 * Reads one consistent view: the reply kind and the stored events after $since.
 * Returns ['reset' => reason] or ['seq' => int, 'events' => string[], 'hasMore' => bool].
 */
function cg_read_changes(array $t, int $since, int $limit): array
{
    $pdo = cg_db();
    $pdo->exec('BEGIN');
    try {
        $meta = cg_meta($pdo, $t['name']);
        if ($since > $meta['seq']) {
            $out = ['reset' => 'ahead', 'seq' => $meta['seq']];
        } elseif ($since < $meta['retained_from']) {
            $out = ['reset' => 'expired', 'seq' => $meta['seq']];
        } else {
            $events = cg_query(
                $pdo,
                'SELECT seq, event FROM cg_changes WHERE tbl = ? AND seq > ? ORDER BY seq ASC LIMIT ?',
                [$t['name'], $since, $limit + 1]
            )->fetchAll();
            $hasMore = count($events) > $limit;
            $events = array_slice($events, 0, $limit);
            $out = [
                'seq' => $events ? (int) end($events)['seq'] : $since,
                'events' => array_column($events, 'event'),
                'hasMore' => $hasMore,
                'current' => $meta['seq'],
            ];
        }
        $pdo->exec('COMMIT');
    } catch (Throwable $e) {
        $pdo->exec('ROLLBACK');
        throw $e;
    }
    return $out;
}

function cg_reset_json(array $t, array $r): string
{
    return cg_json(['type' => 'reset', 'table' => $t['name'], 'seq' => $r['seq'], 'reason' => $r['reset']]);
}

function cg_changes(array $t): string
{
    $s = cg_settings();
    $since = cg_query_uint('since', null);
    $wait = min(cg_query_uint('wait', 0), $s['maxWait']);
    $limit = cg_query_uint('limit', $s['maxChanges']);
    if ($limit < 1) {
        throw cg_bad("Query parameter 'limit' must be at least 1");
    }
    $limit = min($limit, $s['maxChanges']);

    $deadline = microtime(true) + $wait;
    while (true) {
        $r = cg_read_changes($t, $since, $limit);
        if (isset($r['reset'])) {
            return cg_reset_json($t, $r);
        }
        if ($r['events'] || microtime(true) >= $deadline) {
            break;
        }
        usleep(100000);
    }
    return '{"type":"changes","table":' . cg_json($t['name']) . ',"since":' . $since
        . ',"seq":' . $r['seq'] . ',"hasMore":' . ($r['hasMore'] ? 'true' : 'false')
        . ',"events":[' . implode(',', $r['events']) . ']}';
}

/** Streams changes as Server-Sent Events for a short time, then closes. The client reconnects. */
function cg_events(array $t): void
{
    $s = cg_settings();
    $lastId = cg_header('Last-Event-ID');
    if ($lastId !== null && $lastId !== '') {
        if (!preg_match('/^[0-9]{1,16}$/', $lastId)) {
            throw cg_bad('Last-Event-ID must be a whole number');
        }
        $since = (int) $lastId;
    } else {
        $since = cg_query_uint('since', null);
    }

    ignore_user_abort(false);
    set_time_limit(0);
    while (ob_get_level() > 0) {
        ob_end_flush();
    }
    http_response_code(200);
    header('Content-Type: text/event-stream');
    header('X-Accel-Buffering: no');
    cg_common_headers();
    $send = function (string $chunk): bool {
        echo $chunk;
        flush();
        return connection_aborted() === 0;
    };
    $send("retry: 3000\n\n");

    $end = microtime(true) + 30;
    $lastSent = microtime(true);
    while (microtime(true) < $end) {
        $r = cg_read_changes($t, $since, $s['maxChanges']);
        if (isset($r['reset'])) {
            $send("event: reset\ndata: " . cg_reset_json($t, $r) . "\n\n");
            return;
        }
        foreach ($r['events'] as $i => $event) {
            $seq = $since + $i + 1;
            if (!$send("event: change\nid: $seq\ndata: $event\n\n")) {
                return;
            }
            $lastSent = microtime(true);
        }
        $since = $r['seq'];
        if ($r['hasMore']) {
            continue;
        }
        if (microtime(true) - $lastSent >= 10) {
            if (!$send("event: heartbeat\ndata: " . cg_json(['type' => 'heartbeat', 'seq' => $r['current']]) . "\n\n")) {
                return;
            }
            $lastSent = microtime(true);
        }
        usleep(250000);
    }
}

/** Puts the fixture table back to its seed and uses up one sequence number. Test servers only. */
function cg_conformance_reset(): string
{
    $t = cg_table('cg_conformance');
    $pdo = cg_db();
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        cg_seed($pdo, $t);
        cg_query($pdo, 'DELETE FROM cg_changes WHERE tbl = ?', [$t['name']]);
        cg_query($pdo, 'DELETE FROM cg_results WHERE tbl = ?', [$t['name']]);
        cg_query($pdo, 'DELETE FROM cg_removed WHERE tbl = ?', [$t['name']]);
        // seq goes up by one and no event is recorded, so every earlier client is behind retained_from.
        cg_query($pdo, 'UPDATE cg_meta SET seq = seq + 1, retained_from = seq + 1, next_key = 9001 WHERE tbl = ?', [$t['name']]);
        $seq = cg_meta($pdo, $t['name'])['seq'];
        $pdo->exec('COMMIT');
    } catch (Throwable $e) {
        $pdo->exec('ROLLBACK');
        throw $e;
    }
    return cg_json(['type' => 'resetDone', 'table' => $t['name'], 'seq' => $seq]);
}
