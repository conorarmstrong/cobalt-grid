<?php
declare(strict_types=1);

/*
 * Table definitions, the SQLite connection, schema creation and the fixture seed.
 *
 * The column list below is the allow-list. Column keys from a request are only ever
 * looked up here. The SQL name comes from this list, never from the request.
 */

function cg_settings(): array
{
    // The built-in server has one worker unless PHP_CLI_SERVER_WORKERS is above 1.
    // A held request would block that only worker, so long polling stays off there.
    $workers = (int) getenv('PHP_CLI_SERVER_WORKERS');
    $builtIn = PHP_SAPI === 'cli-server';
    $configured = getenv('CG_MAX_WAIT');
    if ($builtIn && $workers < 2) {
        $maxWait = 0;
    } elseif ($configured !== false && $configured !== '') {
        $maxWait = max(0, min(30, (int) $configured));
    } else {
        $maxWait = $builtIn ? 25 : 0;
    }
    return [
        'maxBlockSize' => 500,
        'maxOperations' => 500,
        'maxChanges' => 500,
        'maxWait' => $maxWait,
        'longPoll' => $maxWait > 0,
        'sse' => getenv('CG_SSE') === '1',
        'conformance' => getenv('CG_CONFORMANCE') === '1',
        'token' => (string) (getenv('CG_TOKEN') ?: ''),
        // With a token set, CORS is off unless this names the one origin allowed. Without a token it is open.
        'cors' => getenv('CG_CORS_ORIGIN') ?: (getenv('CG_TOKEN') ? '' : '*'),
        'history' => 1000,
    ];
}

function cg_col(string $key, string $type, array $extra = []): array
{
    return array_merge([
        'key' => $key,
        'sql' => $key,
        'type' => $type,
        'nullable' => true,
        'editable' => true,
        'sortable' => true,
        'filterable' => true,
        'searchable' => false,
    ], $extra);
}

function cg_tables(): array
{
    static $tables = null;
    if ($tables === null) {
        $columns = [
            cg_col('name', 'text', ['searchable' => true, 'maxLength' => 200]),
            cg_col('qty', 'number', ['integer' => true, 'min' => -1000000000, 'max' => 1000000000]),
            cg_col('amount', 'number'),
            cg_col('active', 'boolean'),
            cg_col('due', 'date'),
            cg_col('status', 'text', ['searchable' => true, 'enum' => ['open', 'closed', 'held']]),
            cg_col('code', 'text', ['searchable' => true, 'editable' => false]),
        ];
        $byKey = [];
        foreach ($columns as $c) {
            $byKey[$c['key']] = $c;
        }
        $tables = [
            'cg_conformance' => [
                'name' => 'cg_conformance',
                'sql' => 't_cg_conformance',
                'keyMode' => 'both',
                'columns' => $columns,
                'byKey' => $byKey,
            ],
        ];
    }
    return $tables;
}

function cg_table(string $name): array
{
    $tables = cg_tables();
    if (!preg_match('/^[A-Za-z_][A-Za-z0-9_]{0,63}$/', $name) || !isset($tables[$name])) {
        throw new HttpError(404, 'not_found', 'Unknown table');
    }
    return $tables[$name];
}

function cg_db(): PDO
{
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }
    $path = getenv('CG_DB') ?: dirname(__DIR__) . '/data/cobalt.sqlite';
    $dir = dirname($path);
    if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
        throw new RuntimeException('Cannot create data directory');
    }
    $pdo = new PDO('sqlite:' . $path, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $pdo->exec('PRAGMA busy_timeout = 15000');
    $pdo->exec('PRAGMA journal_mode = WAL');
    $pdo->exec('PRAGMA synchronous = NORMAL');
    cg_setup($pdo);
    return $pdo;
}

const CG_REMOVED_SQL = 'CREATE TABLE IF NOT EXISTS cg_removed (
    tbl TEXT NOT NULL,
    rowkey TEXT NOT NULL,
    PRIMARY KEY (tbl, rowkey)
)';

/** Creates the schema and seeds the fixture on first run. Safe to race. */
function cg_setup(PDO $pdo): void
{
    $has = $pdo->query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'cg_meta'")->fetchColumn();
    if ($has) {
        // A file made by an earlier version has no record of removed keys. Add it.
        $pdo->exec(CG_REMOVED_SQL);
        return;
    }
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        $pdo->exec('CREATE TABLE IF NOT EXISTS cg_meta (
            tbl TEXT PRIMARY KEY,
            seq INTEGER NOT NULL,
            retained_from INTEGER NOT NULL,
            next_key INTEGER NOT NULL
        )');
        $pdo->exec('CREATE TABLE IF NOT EXISTS cg_changes (
            tbl TEXT NOT NULL,
            seq INTEGER NOT NULL,
            event TEXT NOT NULL,
            PRIMARY KEY (tbl, seq)
        )');
        $pdo->exec(CG_REMOVED_SQL);
        $pdo->exec('CREATE TABLE IF NOT EXISTS cg_results (
            tbl TEXT NOT NULL,
            client_id TEXT NOT NULL,
            mutation_id TEXT NOT NULL,
            result TEXT NOT NULL,
            created INTEGER NOT NULL,
            PRIMARY KEY (tbl, client_id, mutation_id)
        )');
        foreach (cg_tables() as $t) {
            $defs = [];
            foreach ($t['columns'] as $c) {
                $defs[] = '"' . $c['sql'] . '" ' . match (true) {
                    $c['type'] === 'number' && empty($c['integer']) => 'REAL',
                    $c['type'] === 'number', $c['type'] === 'boolean' => 'INTEGER',
                    default => 'TEXT',
                };
            }
            $pdo->exec('CREATE TABLE IF NOT EXISTS "' . $t['sql'] . '" (
                rowkey TEXT PRIMARY KEY,
                ord INTEGER NOT NULL,
                version INTEGER NOT NULL,
                ' . implode(', ', $defs) . '
            )');
            $pdo->exec('CREATE INDEX IF NOT EXISTS "' . $t['sql'] . '_ord" ON "' . $t['sql'] . '" (ord)');
            $pdo->prepare('INSERT INTO cg_meta (tbl, seq, retained_from, next_key) VALUES (?, 0, 0, 9001)')
                ->execute([$t['name']]);
            cg_seed($pdo, $t);
        }
        $pdo->exec('COMMIT');
    } catch (Throwable $e) {
        $pdo->exec('ROLLBACK');
        throw $e;
    }
}

/** Replaces the fixture rows with the 50 seed rows. Call inside a transaction. */
function cg_seed(PDO $pdo, array $t): void
{
    $pdo->exec('DELETE FROM "' . $t['sql'] . '"');
    $stmt = $pdo->prepare('INSERT INTO "' . $t['sql'] . '"
        (rowkey, ord, version, name, qty, amount, active, due, status, code)
        VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?)');
    for ($i = 1; $i <= 50; $i++) {
        $p = sprintf('%03d', $i);
        $status = $i % 10 === 0 ? null : ['open', 'closed', 'held'][$i % 3];
        $stmt->bindValue(1, 'r' . $p);
        $stmt->bindValue(2, $i, PDO::PARAM_INT);
        $stmt->bindValue(3, ($i % 5 === 0 ? 'ROW ' : 'Row ') . $p);
        $stmt->bindValue(4, $i, PDO::PARAM_INT);
        $stmt->bindValue(5, (string) ($i * 2.5));
        $stmt->bindValue(6, $i % 2, PDO::PARAM_INT);
        $stmt->bindValue(7, sprintf('2026-03-%02d', (($i - 1) % 28) + 1));
        $stmt->bindValue(8, $status, $status === null ? PDO::PARAM_NULL : PDO::PARAM_STR);
        $stmt->bindValue(9, 'C-' . $p);
        $stmt->execute();
    }
}

/** Binds a list of PHP values by position, with a type for each. */
function cg_bind(PDOStatement $stmt, array $params): void
{
    foreach (array_values($params) as $i => $v) {
        if ($v === null) {
            $stmt->bindValue($i + 1, null, PDO::PARAM_NULL);
        } elseif (is_bool($v)) {
            $stmt->bindValue($i + 1, $v ? 1 : 0, PDO::PARAM_INT);
        } elseif (is_int($v)) {
            $stmt->bindValue($i + 1, $v, PDO::PARAM_INT);
        } elseif (is_float($v)) {
            $stmt->bindValue($i + 1, (string) $v, PDO::PARAM_STR);
        } else {
            $stmt->bindValue($i + 1, (string) $v, PDO::PARAM_STR);
        }
    }
}

function cg_query(PDO $pdo, string $sql, array $params = []): PDOStatement
{
    $stmt = $pdo->prepare($sql);
    cg_bind($stmt, $params);
    $stmt->execute();
    return $stmt;
}

function cg_meta(PDO $pdo, string $table): array
{
    $row = cg_query($pdo, 'SELECT seq, retained_from, next_key FROM cg_meta WHERE tbl = ?', [$table])->fetch();
    return [
        'seq' => (int) $row['seq'],
        'retained_from' => (int) $row['retained_from'],
        'next_key' => (int) $row['next_key'],
    ];
}

/** True when a removed row once had this key. Removed keys are never accepted again. */
function cg_key_retired(PDO $pdo, string $table, string $key): bool
{
    return cg_query($pdo, 'SELECT 1 FROM cg_removed WHERE tbl = ? AND rowkey = ?', [$table, $key])->fetchColumn() !== false;
}

/** A database value as it appears in JSON. */
function cg_from_db(array $col, mixed $v): mixed
{
    if ($v === null) {
        return null;
    }
    return match ($col['type']) {
        'boolean' => (int) $v === 1,
        'number' => is_string($v) ? $v + 0 : $v,
        default => (string) $v,
    };
}

/** A JSON value as it is stored. The value is already validated. */
function cg_to_db(array $col, mixed $v): mixed
{
    if ($v === null) {
        return null;
    }
    if ($col['type'] === 'boolean') {
        return $v ? 1 : 0;
    }
    if ($col['type'] === 'number' && !empty($col['integer'])) {
        return (int) $v;
    }
    return $v;
}

/** The values object of a stored row, every visible column. */
function cg_row_values(array $t, array $row): array
{
    $out = [];
    foreach ($t['columns'] as $c) {
        $out[$c['key']] = cg_from_db($c, $row[$c['sql']]);
    }
    return $out;
}

/** The select list for a row read. */
function cg_select_list(array $t): string
{
    $cols = ['rowkey', 'ord', 'version'];
    foreach ($t['columns'] as $c) {
        $cols[] = '"' . $c['sql'] . '"';
    }
    return implode(', ', $cols);
}
