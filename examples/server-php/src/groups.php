<?php
declare(strict_types=1);

/*
 * Server-side grouping for block reads. One group level per request, built with SQL GROUP BY.
 * Column keys are looked up in the allow-list. Group values and filters are bound parameters.
 */

const CG_AGG_FUNCS = ['sum', 'avg', 'min', 'max', 'count'];

/** The group column definitions, checked against the visible columns. */
function cg_group_columns(array $t, array $keys): array
{
    $cols = [];
    foreach ($keys as $g) {
        if (!is_string($g) || !isset($t['byKey'][$g])) {
            throw cg_bad('Unknown group column');
        }
        $cols[] = $t['byKey'][$g];
    }
    return $cols;
}

/** The group path from the request. Checks the length and the type of each value. */
function cg_group_keys(stdClass $r, array $groupCols): array
{
    if (!property_exists($r, 'groupKeys')) {
        return [];
    }
    if (!is_array($r->groupKeys)) {
        throw cg_bad('groupKeys must be an array');
    }
    if (count($r->groupKeys) > count($groupCols)) {
        throw cg_bad('groupKeys is longer than groupColumns');
    }
    $keys = array_values($r->groupKeys);
    foreach ($keys as $i => $v) {
        if ($v === null) {
            continue;
        }
        if (!cg_type_ok($groupCols[$i], $v) || $v === '') {
            throw cg_bad("groupKeys value does not suit column '{$groupCols[$i]['key']}'");
        }
    }
    return $keys;
}

/** Aggregate items as a list of [column, fn]. Each column may appear once. */
function cg_aggregate_items(array $t, stdClass $r): array
{
    if (!property_exists($r, 'aggregates')) {
        return [];
    }
    if (!is_array($r->aggregates)) {
        throw cg_bad('aggregates must be an array');
    }
    $items = [];
    $seen = [];
    foreach ($r->aggregates as $a) {
        if (!$a instanceof stdClass || !isset($a->colKey, $a->fn) || !is_string($a->colKey) || !is_string($a->fn)) {
            throw cg_bad('Each aggregate needs colKey and fn');
        }
        $col = $t['byKey'][$a->colKey] ?? null;
        if ($col === null || !in_array($a->fn, CG_AGG_FUNCS, true)) {
            throw cg_bad('Unknown aggregate column or function');
        }
        $ok = match ($a->fn) {
            'sum', 'avg' => $col['type'] === 'number',
            'min', 'max' => $col['type'] === 'number' || $col['type'] === 'date',
            default => true,
        };
        if (!$ok || isset($seen[$col['key']])) {
            throw cg_bad("Aggregate '{$a->fn}' is not allowed for column '{$col['key']}'");
        }
        $seen[$col['key']] = true;
        $items[] = [$col, $a->fn];
    }
    return $items;
}

/** The value a cell groups under. Empty text cells group with null. */
function cg_group_expr(array $col): string
{
    $c = '"' . $col['sql'] . '"';
    return $col['type'] === 'text' ? "CASE WHEN $c IS NULL OR $c = '' THEN NULL ELSE $c END" : $c;
}

/** Conditions that keep only the rows on the path. Appends bound values to $p. */
function cg_group_path_sql(array $groupCols, array $keys, array &$p): array
{
    $conds = [];
    foreach ($keys as $i => $v) {
        $e = cg_group_expr($groupCols[$i]);
        $conds[] = $v === null ? "($e IS NULL)" : "($e = " . cg_ph($v, $p) . ')';
    }
    return $conds;
}

/** ORDER BY for the groups of one column: its sort item if there is one, else ascending with null last. */
function cg_group_order_sql(array $col, array $sortItems): string
{
    $dir = 'ASC';
    $nulls = 'last';
    foreach ($sortItems as $item) {
        if ($item->colKey === $col['key']) {
            $dir = $item->direction === 'desc' ? 'DESC' : 'ASC';
            $nulls = $item->nullsPosition ?? 'last';
            break;
        }
    }
    $val = $col['type'] === 'text' ? 'lower(cg_grp)' : 'cg_grp';
    return 'CASE WHEN cg_grp IS NULL THEN 1 ELSE 0 END ' . ($nulls === 'first' ? 'DESC' : 'ASC') . ", $val $dir, cg_grp ASC";
}

/** One group level. Returns [totalRows, groups]. Call inside the read transaction. */
function cg_group_level(PDO $pdo, array $t, string $where, array $p, array $col, array $sortItems, array $aggs, int $start, int $end): array
{
    $tbl = '"' . $t['sql'] . '"';
    $expr = cg_group_expr($col) . ' AS cg_grp';
    $from = "FROM $tbl $where GROUP BY cg_grp";
    $sel = [$expr, 'COUNT(*) AS cg_n'];
    foreach ($aggs as $i => [$ac, $fn]) {
        $c = '"' . $ac['sql'] . '"';
        $sel[] = match ($fn) {
            'count' => ($ac['type'] === 'text' ? "COUNT(CASE WHEN $c IS NOT NULL AND $c <> '' THEN 1 END)" : "COUNT($c)") . " AS cg_a$i",
            default => strtoupper($fn) . "($c) AS cg_a$i",
        };
    }
    $total = (int) cg_query($pdo, "SELECT COUNT(*) FROM (SELECT $expr $from)", $p)->fetchColumn();
    $stmt = cg_query(
        $pdo,
        'SELECT ' . implode(', ', $sel) . " $from ORDER BY " . cg_group_order_sql($col, $sortItems) . ' LIMIT ? OFFSET ?',
        array_merge($p, [$end - $start, $start])
    );
    $groups = [];
    foreach ($stmt as $row) {
        $g = ['key' => cg_from_db($col, $row['cg_grp']), 'count' => (int) $row['cg_n']];
        if ($aggs) {
            $g['aggregates'] = [];
            foreach ($aggs as $i => [$ac, $fn]) {
                $v = $row["cg_a$i"];
                $g['aggregates'][$ac['key']] = match (true) {
                    $v === null => null,
                    $fn === 'min' || $fn === 'max' => cg_from_db($ac, $v),
                    default => $v + 0,
                };
            }
        }
        $groups[] = $g;
    }
    return [$total, $groups];
}
