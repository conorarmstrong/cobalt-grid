<?php
declare(strict_types=1);

/* tableInfo and block reads: sort, filter and quick search pushed down to SQL. */

/** Operators, aggregates and limits shared by every server. Read from protocol-tables.json beside this file. */
function cg_protocol_tables(): array
{
    static $tables = null;
    if ($tables === null) {
        $tables = json_decode((string) file_get_contents(__DIR__ . '/protocol-tables.json'), true, 512, JSON_THROW_ON_ERROR);
    }
    return $tables;
}

/** The operators each column type accepts, built from the operator table. */
function cg_operators(): array
{
    static $byType = null;
    if ($byType === null) {
        $byType = ['text' => [], 'number' => [], 'date' => [], 'boolean' => []];
        foreach (cg_protocol_tables()['operators'] as $op => $types) {
            foreach ($types as $type) {
                $byType[$type][] = $op;
            }
        }
    }
    return $byType;
}

function cg_table_info(array $t): string
{
    $s = cg_settings();
    $seq = cg_meta(cg_db(), $t['name'])['seq'];
    $columns = [];
    foreach ($t['columns'] as $c) {
        $columns[] = [
            'key' => $c['key'],
            'type' => $c['type'],
            'nullable' => $c['nullable'],
            'editable' => $c['editable'],
            'sortable' => $c['sortable'],
            'filterable' => $c['filterable'],
            'searchable' => $c['searchable'],
        ];
    }
    return cg_json([
        'type' => 'tableInfo',
        'protocol' => 1,
        'table' => $t['name'],
        'keyMode' => $t['keyMode'],
        'seq' => $seq,
        'columns' => $columns,
        'limits' => [
            'maxBlockSize' => $s['maxBlockSize'],
            'maxOperations' => $s['maxOperations'],
            'maxChanges' => $s['maxChanges'],
            'maxWait' => $s['maxWait'],
        ],
        'features' => [
            'longPoll' => $s['longPoll'],
            'sse' => $s['sse'],
            'websocket' => false,
            'presence' => false,
            'regex' => false,
            'grouping' => true,
        ],
    ]);
}

function cg_bad(string $message): HttpError
{
    return new HttpError(400, 'bad_request', $message);
}

/** True for a string that is a real calendar date, YYYY-MM-DD. */
function cg_is_date(mixed $v): bool
{
    return is_string($v)
        && preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $v, $m) === 1
        && checkdate((int) $m[2], (int) $m[3], (int) $m[1]);
}

/** True when $v is a JSON value that suits the column type. Null is not checked here. */
function cg_type_ok(array $col, mixed $v): bool
{
    return match ($col['type']) {
        'text' => is_string($v),
        'number' => (is_int($v) || is_float($v)) && is_finite((float) $v),
        'boolean' => is_bool($v),
        'date' => cg_is_date($v),
    };
}

/** A SQL placeholder for a value. Floats are cast so SQLite compares them as numbers. */
function cg_ph(mixed $v, array &$p): string
{
    $p[] = $v;
    return is_float($v) ? 'CAST(? AS REAL)' : '?';
}

function cg_filter_value(array $col, mixed $v, string $what = 'value'): mixed
{
    if ($v === null || !cg_type_ok($col, $v)) {
        throw cg_bad("Filter $what does not suit column '{$col['key']}'");
    }
    return $v;
}

/** Builds one filter's SQL condition. Appends bound values to $p. */
function cg_filter_sql(array $t, mixed $f, array &$p): string
{
    if (!$f instanceof stdClass || !isset($f->colKey, $f->operator) || !is_string($f->colKey) || !is_string($f->operator)) {
        throw cg_bad('Each filter needs colKey and operator');
    }
    $col = $t['byKey'][$f->colKey] ?? null;
    if ($col === null || !$col['filterable']) {
        throw cg_bad('Unknown or unfilterable column');
    }
    $op = $f->operator;
    if (!in_array($op, cg_operators()[$col['type']], true)) {
        throw cg_bad("Operator '$op' is not allowed for column '{$col['key']}'");
    }
    $cs = false;
    if (property_exists($f, 'caseSensitive')) {
        if (!is_bool($f->caseSensitive)) {
            throw cg_bad('caseSensitive must be a boolean');
        }
        $cs = $f->caseSensitive;
    }
    $text = $col['type'] === 'text';
    $c = '"' . $col['sql'] . '"';
    $ne = $text ? "($c IS NOT NULL AND $c <> '')" : "($c IS NOT NULL)";
    $em = $text ? "($c IS NULL OR $c = '')" : "($c IS NULL)";
    $fold = $text && !$cs ? "lower($c)" : $c;
    $fb = $text && !$cs ? 'lower(?)' : '?';

    switch ($op) {
        case 'isEmpty':
            return $em;
        case 'isNotEmpty':
            return $ne;
        case 'in':
        case 'notIn':
            if (!property_exists($f, 'value') || !is_array($f->value)) {
                throw cg_bad("Operator '$op' needs an array value");
            }
            $hasNull = false;
            $members = [];
            foreach ($f->value as $m) {
                if ($m === null) {
                    $hasNull = true;
                } else {
                    $members[] = cg_filter_value($col, $m);
                }
            }
            $parts = [];
            if ($members) {
                $marks = [];
                foreach ($members as $m) {
                    $marks[] = cg_ph($m, $p);
                }
                $parts[] = "($ne AND $c IN (" . implode(', ', $marks) . '))';
            }
            if ($hasNull) {
                $parts[] = $em;
            }
            $in = $parts ? '(' . implode(' OR ', $parts) . ')' : '0';
            return $op === 'in' ? $in : "(NOT $in)";
        case 'between':
            $a = cg_filter_value($col, $f->value ?? null);
            $b = cg_filter_value($col, $f->valueTo ?? null, 'valueTo');
            if ($a > $b) {
                [$a, $b] = [$b, $a];
            }
            $x = cg_ph($a, $p);
            $y = cg_ph($b, $p);
            return "($ne AND $c BETWEEN $x AND $y)";
    }

    if ($op === 'regex') {
        throw cg_bad('regex filters are not supported by this server');
    }
    $v = cg_filter_value($col, $f->value ?? null);
    switch ($op) {
        case 'contains':
            $p[] = $v;
            return "($ne AND instr($fold, $fb) > 0)";
        case 'notContains':
            $p[] = $v;
            return "($ne AND instr($fold, $fb) = 0)";
        case 'startsWith':
            $p[] = $v;
            $p[] = $v;
            return "($ne AND substr($fold, 1, length(?)) = $fb)";
        case 'endsWith':
            if ($v === '') {
                return $ne;
            }
            $p[] = $v;
            $p[] = $v;
            $p[] = $v;
            return "($ne AND length($c) >= length(?) AND substr($fold, -length(?)) = $fb)";
        case 'equals':
        case 'notEquals':
            $sym = $op === 'equals' ? '=' : '<>';
            if ($text) {
                $p[] = $v;
                return "($ne AND $fold $sym $fb)";
            }
            return "($ne AND $c $sym " . cg_ph($v, $p) . ')';
        default:
            $sym = ['gt' => '>', 'gte' => '>=', 'lt' => '<', 'lte' => '<='][$op];
            if ($text) {
                $p[] = $v;
                return "($ne AND $fold $sym $fb)";
            }
            return "($ne AND $c $sym " . cg_ph($v, $p) . ')';
    }
}

/** The text form of a column, for quick search. */
function cg_text_form(array $col): string
{
    $c = '"' . $col['sql'] . '"';
    return match ($col['type']) {
        'number' => "CASE WHEN $c = CAST($c AS INTEGER) THEN CAST(CAST($c AS INTEGER) AS TEXT) ELSE CAST($c AS TEXT) END",
        'boolean' => "CASE $c WHEN 1 THEN 'true' ELSE 'false' END",
        default => $c,
    };
}

function cg_search_sql(array $t, string $q, array &$p): string
{
    $q = strtolower(trim($q));
    if ($q === '') {
        return '';
    }
    $tokens = preg_split('/\s+/u', $q, -1, PREG_SPLIT_NO_EMPTY) ?: [];
    $cols = array_filter($t['columns'], fn($c) => $c['searchable']);
    $all = [];
    foreach ($tokens as $token) {
        $any = [];
        foreach ($cols as $col) {
            $c = '"' . $col['sql'] . '"';
            $any[] = "($c IS NOT NULL AND instr(lower(" . cg_text_form($col) . '), ?) > 0)';
            $p[] = $token;
        }
        $all[] = $any ? '(' . implode(' OR ', $any) . ')' : '0';
    }
    return implode(' AND ', $all);
}

function cg_sort_sql(array $t, array $items): string
{
    $parts = [];
    foreach ($items as $item) {
        if (!$item instanceof stdClass || !isset($item->colKey, $item->direction)
            || !is_string($item->colKey) || !is_string($item->direction)) {
            throw cg_bad('Each sort item needs colKey and direction');
        }
        $col = $t['byKey'][$item->colKey] ?? null;
        if ($col === null || !$col['sortable']) {
            throw cg_bad('Unknown or unsortable column');
        }
        if (!in_array($item->direction, ['asc', 'desc'], true)) {
            throw cg_bad('direction must be asc or desc');
        }
        $nulls = 'last';
        if (property_exists($item, 'nullsPosition')) {
            if (!in_array($item->nullsPosition, ['first', 'last'], true)) {
                throw cg_bad('nullsPosition must be first or last');
            }
            $nulls = $item->nullsPosition;
        }
        $c = '"' . $col['sql'] . '"';
        $empty = $col['type'] === 'text' ? "($c IS NULL OR $c = '')" : "($c IS NULL)";
        $parts[] = "CASE WHEN $empty THEN 1 ELSE 0 END " . ($nulls === 'first' ? 'DESC' : 'ASC');
        $val = $col['type'] === 'text' ? "lower($c)" : $c;
        $parts[] = $val . ($item->direction === 'desc' ? ' DESC' : ' ASC');
    }
    $parts[] = 'ord ASC';
    return implode(', ', $parts);
}

function cg_block(array $t, string $body): string
{
    $s = cg_settings();
    $r = cg_decode_object($body);
    if (($r->type ?? null) !== 'blockRequest') {
        throw cg_bad("type must be 'blockRequest'");
    }
    if (($r->table ?? null) !== $t['name']) {
        throw cg_bad('table does not match the path');
    }
    foreach (['startRow', 'endRow'] as $f) {
        if (!property_exists($r, $f) || !cg_is_uint($r->$f)) {
            throw cg_bad("$f must be a whole number from 0");
        }
    }
    $start = (int) $r->startRow;
    $end = (int) $r->endRow;
    if ($end <= $start) {
        throw cg_bad('endRow must be greater than startRow');
    }
    if (!isset($r->sortModel, $r->filters) || !is_array($r->sortModel) || !is_array($r->filters)
        || !isset($r->quickSearch) || !is_string($r->quickSearch)
        || !isset($r->groupColumns) || !is_array($r->groupColumns)) {
        throw cg_bad('sortModel, filters, quickSearch and groupColumns are required');
    }
    if (property_exists($r, 'pivot')) {
        // An optional part of the protocol this server does not have. The protocol asks it to refuse.
        throw cg_bad('This server does not support pivots');
    }
    if ($end - $start > $s['maxBlockSize']) {
        throw new HttpError(413, 'too_large', "endRow - startRow is " . ($end - $start) . "; maxBlockSize is {$s['maxBlockSize']}");
    }
    $groupCols = cg_group_columns($t, $r->groupColumns);
    $groupKeys = cg_group_keys($r, $groupCols);
    $aggs = cg_aggregate_items($t, $r);

    $p = [];
    $conds = [];
    foreach ($r->filters as $f) {
        $conds[] = cg_filter_sql($t, $f, $p);
    }
    $search = cg_search_sql($t, $r->quickSearch, $p);
    if ($search !== '') {
        $conds[] = "($search)";
    }
    $order = cg_sort_sql($t, $r->sortModel);
    array_push($conds, ...cg_group_path_sql($groupCols, $groupKeys, $p));
    $where = $conds ? 'WHERE ' . implode(' AND ', $conds) : '';
    $tbl = '"' . $t['sql'] . '"';

    $pdo = cg_db();
    $pdo->exec('BEGIN');
    try {
        $seq = cg_meta($pdo, $t['name'])['seq'];
        if (count($groupKeys) < count($groupCols)) {
            [$total, $groups] = cg_group_level($pdo, $t, $where, $p, $groupCols[count($groupKeys)], $r->sortModel, $aggs, $start, $end);
            $pdo->exec('COMMIT');
            return cg_json([
                'type' => 'blockResponse',
                'table' => $t['name'],
                'startRow' => $start,
                'endRow' => $end,
                'totalRows' => $total,
                'seq' => $seq,
                'rows' => [],
                'groups' => $groups,
            ]);
        }
        $total = (int) cg_query($pdo, "SELECT COUNT(*) FROM $tbl $where", $p)->fetchColumn();
        $rows = [];
        $stmt = cg_query(
            $pdo,
            'SELECT ' . cg_select_list($t) . " FROM $tbl $where ORDER BY $order LIMIT ? OFFSET ?",
            array_merge($p, [$end - $start, $start])
        );
        foreach ($stmt as $row) {
            $rows[] = [
                'key' => (string) $row['rowkey'],
                'version' => (int) $row['version'],
                'values' => cg_row_values($t, $row),
            ];
        }
        $pdo->exec('COMMIT');
    } catch (Throwable $e) {
        $pdo->exec('ROLLBACK');
        throw $e;
    }
    return cg_json([
        'type' => 'blockResponse',
        'table' => $t['name'],
        'startRow' => $start,
        'endRow' => $end,
        'totalRows' => $total,
        'seq' => $seq,
        'rows' => $rows,
    ]);
}
