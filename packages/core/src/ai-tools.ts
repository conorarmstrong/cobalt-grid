import { generateAISchema, type AIGridSchema } from './ai-and-formatting.js';
import { proposeEdits, type ProposeEditsOptions, type ToolProposal } from './ai-edits.js';
import type { AuditGovernanceManager } from './audit-governance.js';
import { computeAggregation } from './aggregation.js';
import { getCellValue } from './data-pipeline.js';
import { isRelativeDate } from './filter-match.js';
import { applyFilters, validateFilter } from './filter-apply.js';
import type { GridEngine } from './grid-engine.js';
import { canGroupColumn } from './internal/column-locks.js';
import type { AggregationFnName, ColumnDef, ColumnFilter, ColumnKey, FilterCondition, GridRow, RowId, SortModelItem } from './types.js';
import { applyNaturalLanguageQuery, type NLQueryAction } from './natural-language-query.js';

// ==================== FILTERS WRITTEN IN PLAIN LANGUAGE ====================

/** What your model returns for a plain-language filter: the column filters that replace the current ones. */
export type FilterModel = ColumnFilter[];

/** What a `NaturalLanguageFilterHook` is given besides the words and the schema. */
export interface NaturalLanguageFilterCall {
  /** Aborted when the grid gives up waiting, so a request can be cancelled. */
  signal: AbortSignal;
}

/**
 * Your own model, behind the grid. It gets the user's words and the grid's schema, and returns a `FilterModel`.
 * The schema holds column keys, titles and types, and holds no cell values unless `sampleRows` is set.
 */
export type NaturalLanguageFilterHook = (text: string, schema: AIGridSchema, call: NaturalLanguageFilterCall) => FilterModel | Promise<FilterModel>;

/** A filter `validateFilterModel` refused, and why. */
export interface RejectedFilter {
  filter: unknown;
  reason: string;
}

export interface FilterModelCheck {
  /** The filters that passed, rebuilt from their known fields only */
  filters: ColumnFilter[];
  rejected: RejectedFilter[];
}

const MAX_FILTERS = 20;
const MAX_CONDITIONS = 5;
const MAX_LIST = 100;
const MAX_TEXT = 500;
const MAX_LIST_TEXT = 5000;
const MAX_DELAY = 2 ** 31 - 1;
const VALUELESS = /* @__PURE__ */ new Set(['isEmpty', 'isNotEmpty']);
const NUMERIC = /* @__PURE__ */ new Set(['number', 'currency', 'percent', 'bigint', 'progress', 'rating']);
const DATED = /* @__PURE__ */ new Set(['date', 'datetime']);
const ORDERED = /* @__PURE__ */ new Set(['gt', 'gte', 'lt', 'lte', 'between']);

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isScalar = (v: unknown) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint';

function readableNumber(v: unknown): boolean {
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'bigint') return true;
  if (typeof v !== 'string' || v.trim() === '') return false;
  return Number.isFinite(Number(v.replace(/[,\s%$€£]/g, '')));
}

function readableDate(v: unknown): boolean {
  if (typeof v === 'number') return Number.isFinite(v);
  return typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Date.parse(v));
}

/** Why one condition is refused, or null. `col` is the column it filters. */
function conditionProblem<T>(c: Record<string, unknown>, col: ColumnDef<T>): string | null {
  if (typeof c.operator !== 'string' || c.operator === '') return 'operator is missing';
  const op = c.operator;
  if (VALUELESS.has(op)) return null;
  const type = col.dataType ?? 'text';
  const needsNumber = NUMERIC.has(type) && (ORDERED.has(op) || op === 'equals' || op === 'notEquals');
  const needsDate = DATED.has(type) && (ORDERED.has(op) || op === 'equals' || op === 'notEquals');
  const bounds = op === 'between' ? [c.value, c.valueTo] : [c.value];
  // A second value that is not used is still checked, so nothing odd is kept in the engine's state
  if (op !== 'between' && c.valueTo !== undefined && c.valueTo !== null) {
    if (!isScalar(c.valueTo)) return `${op} needs a plain text, number or boolean valueTo`;
    if (typeof c.valueTo === 'string' && c.valueTo.length > MAX_TEXT) return `the valueTo is longer than ${MAX_TEXT} characters`;
  }
  if (op === 'in' || op === 'notIn') {
    if (!Array.isArray(c.value) || c.value.length === 0 || c.value.length > MAX_LIST) return `${op} needs a list of 1 to ${MAX_LIST} values`;
    if (!c.value.every((v) => isScalar(v) || v === null)) return `${op} values must be plain text, numbers or booleans`;
    let chars = 0;
    for (const v of c.value) {
      if (typeof v !== 'string') continue;
      if (v.length > MAX_TEXT) return `a value is longer than ${MAX_TEXT} characters`;
      chars += v.length;
    }
    if (chars > MAX_LIST_TEXT) return `the list is longer than ${MAX_LIST_TEXT} characters in all`;
    if (NUMERIC.has(type) && !c.value.every(readableNumber)) return `${op} values for "${col.key}" must be numbers`;
    return null;
  }
  if (op === 'relative') return isRelativeDate(c.value) ? null : 'relative needs the name of a relative date';
  for (const v of bounds) {
    if (!isScalar(v)) return `${op} needs a plain text, number or boolean value`;
    if (typeof v === 'string' && v.length > MAX_TEXT) return `the value is longer than ${MAX_TEXT} characters`;
    if (needsNumber && !readableNumber(v)) return `"${col.key}" is a number column and ${String(v)} is not a number`;
    if (needsDate && !readableDate(v)) return `"${col.key}" is a date column and ${String(v)} is not a date`;
  }
  return null;
}

/**
 * Checks a model's answer against the grid's columns before it is applied. Unknown columns and operators,
 * values a column cannot read (text for a number column, a date that is not a date), regexes that fail
 * `validateFilter`, oversized lists and anything that is not a plain object are refused. Each accepted filter is
 * rebuilt from its known fields, so extra properties a model made up never reach the engine. It never throws.
 */
export function validateFilterModel<T>(model: unknown, columns: ReadonlyArray<ColumnDef<T>>): FilterModelCheck {
  const out: FilterModelCheck = { filters: [], rejected: [] };
  if (!Array.isArray(model)) {
    out.rejected.push({ filter: model, reason: 'the filter model must be a list' });
    return out;
  }
  if (model.length > MAX_FILTERS) {
    out.rejected.push({ filter: model.length, reason: `more than ${MAX_FILTERS} filters` });
    return out;
  }
  for (const item of model) {
    const refuse = (reason: string) => out.rejected.push({ filter: item, reason });
    if (!isPlain(item)) {
      refuse('a filter must be an object');
      continue;
    }
    const col = typeof item.colKey === 'string' ? columns.find((c) => c.key === item.colKey) : undefined;
    if (!col) {
      refuse(`unknown column "${String(item.colKey)}"`);
      continue;
    }
    const extras = item.extraConditions;
    if (extras !== undefined && (!Array.isArray(extras) || extras.length > MAX_CONDITIONS || !extras.every(isPlain))) {
      refuse('extraConditions must be a short list of conditions');
      continue;
    }
    const logic = item.extraLogic;
    if (logic !== undefined && logic !== 'AND' && logic !== 'OR') {
      refuse('extraLogic must be AND or OR');
      continue;
    }
    const conditions = [item, ...((extras as Record<string, unknown>[] | undefined) ?? [])];
    let problem: string | null = null;
    for (const c of conditions) problem ??= conditionProblem(c, col);
    if (problem) {
      refuse(problem);
      continue;
    }
    const pick = (c: Record<string, unknown>): FilterCondition => {
      const f: FilterCondition = { operator: c.operator as string };
      if (c.value !== undefined) f.value = Array.isArray(c.value) ? [...c.value] : c.value;
      if (c.operator === 'between' && c.valueTo !== undefined) f.valueTo = c.valueTo;
      if (typeof c.caseSensitive === 'boolean') f.caseSensitive = c.caseSensitive;
      return f;
    };
    const built: ColumnFilter = { colKey: col.key, ...pick(item) };
    if (extras) {
      built.extraConditions = (extras as Record<string, unknown>[]).map(pick);
      if (logic) built.extraLogic = logic;
    }
    // The engine's own check: regexes, unreadable bounds and unknown operators
    const engineProblem = validateFilter(built, columns);
    if (engineProblem) {
      refuse(`${engineProblem} on "${col.key}"`);
      continue;
    }
    out.filters.push(built);
  }
  return out;
}

export interface NaturalLanguageFilterOptions {
  /** Your model. Without it, only the built-in English parser runs. */
  ask?: NaturalLanguageFilterHook;
  /** Run the built-in English parser when there is no model, it fails, or its answer is refused. Default `true`. */
  fallback?: boolean;
  /** How many rows of sample values go to the model in the schema, 0 to 5. Default 0: the model sees the columns and never a row. */
  sampleRows?: number;
  /** Milliseconds to wait for the model before the built-in parser answers instead. 0 waits for ever. Default 20000. */
  timeoutMs?: number;
}

export interface NaturalLanguageFilterResult {
  /** True when a filter or an action was applied */
  ok: boolean;
  /** Who answered: your model, or the built-in parser. `'none'` when nothing was applied. */
  source: 'model' | 'parser' | 'none';
  /** The filters applied from a model's answer */
  filters: ColumnFilter[];
  /** What the check refused, when the model's answer was not used */
  rejected: RejectedFilter[];
  /** One line for the user */
  summary: string;
  /** What the model hook threw, when it did */
  error?: string;
  /** What the parser did, when it answered */
  action?: NLQueryAction;
  /** What was applied, one short text each, for the user to read: `Price > 50`, `Region in EMEA, APAC`. Empty when nothing was. */
  chips: string[];
  /** Puts the filters and the search back as they were before this call */
  undo: () => void;
}

/** Puts filters, the compound filter, the quick search, the sort and the grouping back. */
function snapshot<T>(engine: GridEngine<T>): () => void {
  const s = engine.getState();
  const filters = [...s.filters];
  const compound = s.compoundFilter ?? null;
  const search = s.quickSearch;
  const sort = [...s.sortModel];
  const groups = [...s.grouping.columns];
  const selected = [...s.selectedRowIds];
  return () => {
    engine.setFilters(filters);
    engine.setCompoundFilter(compound);
    engine.setQuickSearch(search);
    engine.setSortModel(sort);
    engine.setGrouping({ columns: groups });
    engine.setSelectedRowIds(selected);
  };
}

const OPERATOR_TEXT: Record<string, string> = {
  equals: '=',
  notEquals: '!=',
  gt: '>',
  gte: '>=',
  lt: '<',
  lte: '<=',
  contains: 'contains',
  notContains: 'does not contain',
  startsWith: 'starts with',
  endsWith: 'ends with',
  regex: 'matches',
};

function describeCondition(c: FilterCondition): string {
  const v = (x: unknown) => (x === null || x === undefined ? '' : String(x));
  switch (c.operator) {
    case 'between': return `between ${v(c.value)} and ${v(c.valueTo)}`;
    case 'in': return `in ${(c.value as unknown[]).map(v).join(', ')}`;
    case 'notIn': return `not in ${(c.value as unknown[]).map(v).join(', ')}`;
    case 'isEmpty': return 'is empty';
    case 'isNotEmpty': return 'is not empty';
    case 'relative': return `is ${v(c.value).replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase()}`;
    default: return `${OPERATOR_TEXT[c.operator] ?? c.operator} ${v(c.value)}`;
  }
}

/** One short text for a filter: `Price > 50`. More conditions on the column follow, joined by their logic. */
function describeFilter<T>(f: ColumnFilter, columns: ReadonlyArray<ColumnDef<T>>): string {
  const title = columns.find((c) => c.key === f.colKey)?.title ?? String(f.colKey);
  let text = `${title} ${describeCondition(f)}`;
  const join = (f.extraLogic ?? 'AND').toLowerCase();
  for (const x of f.extraConditions ?? []) {
    const more = describeCondition(x);
    // "Price < 10 or > 80" reads better than "Price < 10 or price > 80"
    text += ` ${join} ${more}`;
  }
  return text;
}

/** Waits for the model, and gives up after `ms`. Resolves to the answer, or throws. */
async function askWithin(ms: number, run: (signal: AbortSignal) => FilterModel | Promise<FilterModel>): Promise<FilterModel> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const answer = Promise.resolve().then(() => run(controller.signal));
  // 0, a negative, NaN and Infinity wait for ever. A delay past what setTimeout holds would fire at once.
  if (!(ms > 0) || !Number.isFinite(ms) || ms > MAX_DELAY) return answer;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`The model timed out after ${ms} ms.`));
    }, ms);
  });
  answer.catch(() => undefined);
  try {
    return await Promise.race([answer, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Applies a filter written in plain words. With `ask`, your model turns the words into a `FilterModel`, which is
 * checked by `validateFilterModel` and applied only when every filter passes. When the model throws, answers
 * with something refused, or is not given, the built-in English parser (`applyNaturalLanguageQuery`) answers
 * instead, unless `fallback` is `false`. The grid ships no model and no key: `ask` is your own code.
 */
export async function applyNaturalLanguageFilter<T>(
  engine: GridEngine<T>,
  text: string,
  options: NaturalLanguageFilterOptions = {}
): Promise<NaturalLanguageFilterResult> {
  const undo = snapshot(engine);
  const none = (summary: string, extra: Partial<NaturalLanguageFilterResult> = {}): NaturalLanguageFilterResult => ({
    ok: false,
    source: 'none',
    filters: [],
    rejected: [],
    summary,
    chips: [],
    undo,
    ...extra,
  });
  const words = text.trim();
  if (words === '') return none('Nothing to apply.');
  let refused: RejectedFilter[] = [];
  let error: string | undefined;
  if (options.ask) {
    try {
      const s = engine.getState();
      const limit = Math.max(0, Math.min(5, Math.floor(options.sampleRows ?? 0)));
      const schema = generateAISchema(s.columns, s.rawRows, limit);
      const ask = options.ask;
      const answer = await askWithin(options.timeoutMs ?? 20000, (signal) => ask(words, schema, { signal }));
      // The columns may have changed while the model was thinking
      const columns = engine.getState().columns;
      const checked = validateFilterModel(answer, columns);
      // An empty answer is not "clear the filters": the user's filters stay and the reader answers
      if (checked.rejected.length === 0 && checked.filters.length === 0) {
        refused = [{ filter: answer, reason: 'the model returned no filters' }];
      } else if (checked.rejected.length === 0) {
        engine.setFilters(checked.filters);
        engine.setCompoundFilter(null);
        const n = checked.filters.length;
        return {
          ok: true,
          source: 'model',
          filters: checked.filters,
          rejected: [],
          summary: `Applied ${n} filter${n === 1 ? '' : 's'}.`,
          chips: checked.filters.map((f) => describeFilter(f, columns)),
          undo,
        };
      }
      else refused = checked.rejected;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    if (options.fallback === false) {
      return none(error ? `The model failed: ${error}` : `The model's answer was refused: ${refused.map((r) => r.reason).join('; ')}`, { rejected: refused, error });
    }
  }
  const action = applyNaturalLanguageQuery(engine, words);
  if (action.type === 'unknown') return none(action.summary, { rejected: refused, error, action });
  return { ok: true, source: 'parser', filters: [], rejected: refused, summary: action.summary, error, action, chips: action.chips ?? [action.summary], undo };
}

// ==================== TOOLS FOR A CHAT THAT DRIVES THE GRID ====================

export type { ProposalOutcome, ProposeEditsOptions, ToolProposal } from './ai-edits.js';

export type GridToolName = 'filter' | 'sort' | 'group' | 'select' | 'summarise' | 'createChart' | 'proposeEdits';

/** A tool described for a model: pass `name`, `description` and `parameters` to its tool-calling API as they are. */
export interface GridToolDefinition {
  name: GridToolName;
  description: string;
  /** JSON Schema for the arguments */
  parameters: Record<string, unknown>;
  /** True when the tool changes the grid, so the result can be undone */
  mutates: boolean;
}

/** A tool call from a model. `arguments` may be an object or the JSON text of one. */
export interface GridToolCall {
  name: string;
  arguments?: unknown;
}

export interface GridToolResult {
  name: string;
  ok: boolean;
  /** What was done, or why it was refused. Safe to show the user and to give back to the model. */
  message: string;
  /** Read-only answers, such as the numbers of `summarise` */
  data?: unknown;
  /** Puts the grid back as it was before the call. Absent for read-only tools and refusals. */
  undo?: () => void;
  /** Edits from `proposeEdits`. Nothing is written until your code calls `approve`, once a person has agreed. */
  proposal?: ToolProposal;
}

export type GridChartType = 'bar' | 'line' | 'area' | 'pie' | 'scatter';

/** What `createChart` hands to your chart code. Every column key has been checked. */
export interface GridChartSpec {
  type: GridChartType;
  title?: string;
  category?: ColumnKey;
  series?: ColumnKey[];
  aggregation?: 'none' | 'sum' | 'avg' | 'count' | 'min' | 'max';
}

export interface GridToolsOptions<T = Record<string, unknown>> {
  /** Names the actor in the audit log. Default `'chat assistant'`. */
  actorLabel?: string;
  /** Every call, applied or refused, is recorded here as an `'ai-tool'` entry */
  audit?: AuditGovernanceManager;
  /** Limit the tools offered. Default: all that can work. */
  allow?: GridToolName[];
  /** Draws a chart. Without it the `createChart` tool is not offered. Return a function that removes it, for undo. */
  createChart?: (spec: GridChartSpec) => (() => void) | void;
  /** Lets the model propose cell edits for a person to approve. Needs `audit`. Without both the `proposeEdits` tool is not offered. */
  proposeEdits?: ProposeEditsOptions<T>;
  /** The most rows `select` may select. Default 1000. */
  maxSelect?: number;
  /** How many rows of sample values the schema holds. Default 5. */
  sampleRows?: number;
}

export interface GridTools {
  /** The tools to offer the model */
  definitions: GridToolDefinition[];
  /** The grid's schema, for the model's first message */
  schema: () => AIGridSchema;
  /** Validates and runs one call. It never throws. */
  run: (call: GridToolCall) => GridToolResult;
}

const SUMMARY_FNS = ['sum', 'avg', 'min', 'max', 'count'] as const;
const CHART_TYPES: GridChartType[] = ['bar', 'line', 'area', 'pie', 'scatter'];
const CHART_AGG = ['none', 'sum', 'avg', 'count', 'min', 'max'] as const;

const filterSchema = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      colKey: { type: 'string' },
      operator: {
        type: 'string',
        enum: ['contains', 'notContains', 'equals', 'notEquals', 'startsWith', 'endsWith', 'gt', 'gte', 'lt', 'lte', 'between', 'in', 'notIn', 'isEmpty', 'isNotEmpty', 'relative'],
      },
      value: {},
      valueTo: {},
    },
    required: ['colKey', 'operator'],
  },
};

const isData = <T>(r: GridRow<T>) => !r.kind || r.kind === 'data';

/**
 * The tools for a chat that drives the grid: `filter`, `sort`, `group`, `select`, `summarise`, `createChart` and `proposeEdits`.
 * Every call is checked against the grid's columns before anything is applied, a refusal changes nothing, and each
 * call that changes the grid returns an `undo`. With `audit`, every call is logged. No model is called here: your
 * code sends `definitions` to its model and passes each tool call it gets back to `run`.
 */
export function createGridTools<T>(engine: GridEngine<T>, options: GridToolsOptions<T> = {}): GridTools {
  const label = options.actorLabel ?? 'chat assistant';
  const maxSelect = Math.max(1, options.maxSelect ?? 1000);
  const columns = () => engine.getState().columns;
  const colOf = (key: unknown) => (typeof key === 'string' ? columns().find((c) => c.key === key) : undefined);

  const all: GridToolDefinition[] = [
    {
      name: 'filter',
      description: 'Show only the rows that match. Replaces the column filters, or adds to them with mode "add". An empty list with mode "replace" clears them.',
      parameters: {
        type: 'object',
        properties: { filters: filterSchema, mode: { type: 'string', enum: ['replace', 'add'] } },
        required: ['filters'],
      },
      mutates: true,
    },
    {
      name: 'sort',
      description: 'Sort the rows by one or more columns. An empty list clears the sort.',
      parameters: {
        type: 'object',
        properties: {
          sort: {
            type: 'array',
            items: { type: 'object', properties: { colKey: { type: 'string' }, direction: { type: 'string', enum: ['asc', 'desc'] } }, required: ['colKey', 'direction'] },
          },
        },
        required: ['sort'],
      },
      mutates: true,
    },
    {
      name: 'group',
      description: 'Group the rows by one or more columns. An empty list removes the grouping.',
      parameters: { type: 'object', properties: { columns: { type: 'array', items: { type: 'string' } } }, required: ['columns'] },
      mutates: true,
    },
    {
      name: 'select',
      description: 'Select rows: the rows that match "where", or the rows named in "rowIds". With "clear" true, clears the selection.',
      parameters: {
        type: 'object',
        properties: { where: filterSchema, rowIds: { type: 'array', items: {} }, clear: { type: 'boolean' } },
      },
      mutates: true,
    },
    {
      name: 'summarise',
      description: 'Work out sum, avg, min, max or count of a column over the rows now shown, optionally for each value of another column. Changes nothing.',
      parameters: {
        type: 'object',
        properties: { colKey: { type: 'string' }, fn: { type: 'string', enum: [...SUMMARY_FNS] }, groupBy: { type: 'string' } },
        required: ['colKey', 'fn'],
      },
      mutates: false,
    },
    {
      name: 'createChart',
      description: 'Draw a chart of the rows now shown.',
      parameters: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: CHART_TYPES },
          title: { type: 'string' },
          category: { type: 'string' },
          series: { type: 'array', items: { type: 'string' } },
          aggregation: { type: 'string', enum: [...CHART_AGG] },
        },
        required: ['type'],
      },
      mutates: true,
    },
    {
      name: 'proposeEdits',
      description:
        'Propose new cell values for a person to approve. Changes nothing by itself. Give "edits" to name cells, or "where" and "set" to put the same values in every row that matches. At most 100 cells, and no formulas.',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: 'One short sentence that says what changes and why' },
          edits: {
            type: 'array',
            items: { type: 'object', properties: { rowId: {}, colKey: { type: 'string' }, value: {} }, required: ['rowId', 'colKey', 'value'] },
          },
          where: filterSchema,
          set: { type: 'array', items: { type: 'object', properties: { colKey: { type: 'string' }, value: {} }, required: ['colKey', 'value'] } },
        },
        required: ['summary'],
      },
      mutates: false,
    },
  ];
  const allowed = new Set<string>(options.allow ?? all.map((d) => d.name));
  const definitions = all.filter((d) => allowed.has(d.name) && (d.name !== 'createChart' || options.createChart) && (d.name !== 'proposeEdits' || (options.proposeEdits && options.audit)));

  const shown = (): GridRow<T>[] => {
    const s = engine.getState();
    return applyFilters(s.rawRows, s.columns, s.filters, s.compoundFilter ?? null, s.quickSearch).filter(isData);
  };

  const handlers: Record<GridToolName, (args: Record<string, unknown>) => GridToolResult | string> = {
    filter(args) {
      const checked = validateFilterModel(args.filters, columns());
      if (checked.rejected.length > 0) return `Refused: ${checked.rejected.map((r) => r.reason).join('; ')}.`;
      const undo = snapshot(engine);
      const mode = args.mode === 'add' ? 'add' : 'replace';
      const next = mode === 'add' ? [...engine.getState().filters.filter((f) => !checked.filters.some((n) => n.colKey === f.colKey)), ...checked.filters] : checked.filters;
      engine.setFilters(next);
      const n = checked.filters.length;
      return { name: 'filter', ok: true, undo, message: n === 0 ? 'Cleared the column filters.' : `Filtered by ${checked.filters.map((f) => f.colKey).join(', ')}. ${engine.getState().filteredRowCount} rows match.` };
    },
    sort(args) {
      const list = args.sort;
      if (!Array.isArray(list) || list.length > 5) return 'Refused: sort must be a list of up to 5 columns.';
      const model: SortModelItem[] = [];
      for (const item of list) {
        const col = isPlain(item) ? colOf(item.colKey) : undefined;
        if (!col) return `Refused: unknown column "${isPlain(item) ? String(item.colKey) : String(item)}".`;
        if (col.sortable === false) return `Refused: "${col.key}" cannot be sorted.`;
        const direction = isPlain(item) ? item.direction : undefined;
        if (direction !== 'asc' && direction !== 'desc') return `Refused: the direction for "${col.key}" must be asc or desc.`;
        if (model.some((m) => m.colKey === col.key)) return `Refused: "${col.key}" is listed twice.`;
        model.push({ colKey: col.key, direction });
      }
      const undo = snapshot(engine);
      engine.setSortModel(model);
      return { name: 'sort', ok: true, undo, message: model.length === 0 ? 'Cleared the sort.' : `Sorted by ${model.map((m) => `${m.colKey} ${m.direction}`).join(', ')}.` };
    },
    group(args) {
      const list = args.columns;
      if (!Array.isArray(list) || list.length > 4) return 'Refused: group by a list of up to 4 columns.';
      const keys: ColumnKey[] = [];
      for (const k of list) {
        const col = colOf(k);
        if (!col) return `Refused: unknown column "${String(k)}".`;
        if (!canGroupColumn(col)) return `Refused: "${col.key}" cannot be grouped.`;
        if (!keys.includes(col.key)) keys.push(col.key);
      }
      const undo = snapshot(engine);
      engine.setGrouping({ columns: keys });
      return { name: 'group', ok: true, undo, message: keys.length === 0 ? 'Removed the grouping.' : `Grouped by ${keys.join(', ')}.` };
    },
    select(args) {
      if (engine.isServerSide()) return 'Refused: rows from a server are not all loaded, so they cannot be matched here.';
      let ids: RowId[] = [];
      if (args.clear === true) ids = [];
      else if (Array.isArray(args.rowIds)) {
        if (args.rowIds.length > maxSelect) return `Refused: more than ${maxSelect} rows.`;
        for (const id of args.rowIds) {
          if (typeof id !== 'string' && typeof id !== 'number') return 'Refused: row ids must be text or numbers.';
          if (!engine.getRowById(id)) return `Refused: no row with id ${String(id)}.`;
          ids.push(id);
        }
      } else if (args.where !== undefined) {
        const checked = validateFilterModel(args.where, columns());
        if (checked.rejected.length > 0) return `Refused: ${checked.rejected.map((r) => r.reason).join('; ')}.`;
        const s = engine.getState();
        const hits = applyFilters(shown(), s.columns, checked.filters, null, '');
        if (hits.length > maxSelect) return `Refused: ${hits.length} rows match, and at most ${maxSelect} can be selected.`;
        ids = hits.map((r) => r.id);
      } else return 'Refused: give "where", "rowIds" or "clear".';
      const undo = snapshot(engine);
      engine.setSelectedRowIds(ids);
      const now = engine.getState().selectedRowIds.size;
      return { name: 'select', ok: true, undo, message: now === 0 ? 'Cleared the selection.' : `Selected ${now} row${now === 1 ? '' : 's'}.` };
    },
    summarise(args) {
      if (engine.isServerSide()) return 'Refused: rows from a server are not all loaded, so they cannot be summarised here.';
      const col = colOf(args.colKey);
      if (!col) return `Refused: unknown column "${String(args.colKey)}".`;
      const fn = args.fn;
      if (typeof fn !== 'string' || !(SUMMARY_FNS as readonly string[]).includes(fn)) return 'Refused: fn must be sum, avg, min, max or count.';
      const by = args.groupBy === undefined ? undefined : colOf(args.groupBy);
      if (args.groupBy !== undefined && !by) return `Refused: unknown column "${String(args.groupBy)}".`;
      // The values of a masked column are not for a model, so it can only be counted
      if ((col.dataType === 'masked' && fn !== 'count') || by?.dataType === 'masked') return `Refused: the values of "${by?.dataType === 'masked' ? by.key : col.key}" are hidden.`;
      const rows = shown();
      const calc = (list: GridRow<T>[]) => computeAggregation(fn as AggregationFnName, list.map((r) => getCellValue(r, col)), list);
      if (!by) {
        const value = calc(rows);
        return { name: 'summarise', ok: true, data: { value, rows: rows.length }, message: `${fn} of ${col.key} over ${rows.length} rows is ${String(value)}.` };
      }
      const buckets = new Map<string, GridRow<T>[]>();
      for (const r of rows) {
        const k = String(getCellValue(r, by) ?? '');
        const list = buckets.get(k);
        if (list) list.push(r);
        else buckets.set(k, [r]);
      }
      if (buckets.size > 200) return `Refused: ${by.key} has ${buckets.size} different values. Summarise a column with fewer.`;
      const groups = [...buckets].map(([key, list]) => ({ key, value: calc(list), rows: list.length }));
      return { name: 'summarise', ok: true, data: { groups }, message: `${fn} of ${col.key} for each ${by.key}: ${groups.map((g) => `${g.key} ${String(g.value)}`).join(', ')}.` };
    },
    createChart(args) {
      const make = options.createChart;
      if (!make) return 'Refused: charts are not available.';
      const type = args.type as GridChartType;
      if (!CHART_TYPES.includes(type)) return `Refused: the chart type must be one of ${CHART_TYPES.join(', ')}.`;
      const spec: GridChartSpec = { type };
      if (args.title !== undefined) {
        if (typeof args.title !== 'string' || args.title.length > 200) return 'Refused: the title must be text of up to 200 characters.';
        spec.title = args.title;
      }
      if (args.category !== undefined) {
        const col = colOf(args.category);
        if (!col) return `Refused: unknown column "${String(args.category)}".`;
        spec.category = col.key;
      }
      if (args.series !== undefined) {
        if (!Array.isArray(args.series) || args.series.length === 0 || args.series.length > 8) return 'Refused: series must be 1 to 8 columns.';
        const keys: ColumnKey[] = [];
        for (const k of args.series) {
          const col = colOf(k);
          if (!col) return `Refused: unknown column "${String(k)}".`;
          keys.push(col.key);
        }
        spec.series = keys;
      }
      if (args.aggregation !== undefined) {
        if (!(CHART_AGG as readonly unknown[]).includes(args.aggregation)) return `Refused: aggregation must be one of ${CHART_AGG.join(', ')}.`;
        spec.aggregation = args.aggregation as GridChartSpec['aggregation'];
      }
      const remove = make(spec);
      return { name: 'createChart', ok: true, undo: remove ? () => remove() : undefined, message: `Drew a ${type} chart${spec.title ? ` titled "${spec.title}"` : ''}.` };
    },
    proposeEdits(args) {
      if (!options.proposeEdits || !options.audit) return 'Refused: edits are not available.';
      if (engine.isServerSide()) return 'Refused: rows from a server are not all loaded, so edits cannot be proposed here.';
      const { summary, edits, where, set } = args;
      if (typeof summary !== 'string' || summary.trim() === '' || summary.length > 200) return 'Refused: the summary must be text of up to 200 characters.';
      if ((edits === undefined) === (where === undefined)) return 'Refused: give "edits", or "where" with "set".';
      const list = edits ?? set;
      if (!Array.isArray(list) || list.length === 0 || !list.every((e) => isPlain(e) && 'value' in e)) return `Refused: "${edits === undefined ? 'set' : 'edits'}" must be a list of changes, each with a value.`;
      let cells = list as { rowId: unknown; colKey: unknown; value: unknown }[];
      if (where !== undefined) {
        const checked = validateFilterModel(where, columns());
        if (checked.rejected.length > 0) return `Refused: ${checked.rejected.map((r) => r.reason).join('; ')}.`;
        if (checked.filters.length === 0) return 'Refused: "where" must hold a condition.';
        const hits = applyFilters(shown(), columns(), checked.filters, null, '');
        if (hits.length === 0) return 'Refused: no rows match.';
        cells = hits.flatMap((row) => cells.map((c) => ({ rowId: row.id, colKey: c.colKey, value: c.value })));
      }
      const proposal = proposeEdits(engine, options.audit, options.proposeEdits, label, summary.trim(), cells);
      if (typeof proposal === 'string') return proposal;
      const n = proposal.changes.length;
      return { name: 'proposeEdits', ok: true, proposal, message: `Proposed ${n} change${n === 1 ? '' : 's'}: ${summary.trim()}. Waiting for a person to approve.` };
    },
  };

  const record = (name: string, result: GridToolResult) => {
    options.audit?.record({
      actor: 'ai',
      actorLabel: label,
      action: 'ai-tool',
      summary: `${name}: ${result.message}`,
      changes: [],
      approved: result.ok,
    });
  };

  const run = (call: GridToolCall): GridToolResult => {
    const name = typeof call?.name === 'string' ? call.name : '';
    const refuse = (message: string): GridToolResult => {
      const r: GridToolResult = { name, ok: false, message };
      record(name || 'unknown', r);
      return r;
    };
    try {
      if (!definitions.some((d) => d.name === name)) return refuse(`Refused: "${name}" is not a tool you may use.`);
      let args: unknown = call.arguments ?? {};
      if (typeof args === 'string') {
        try {
          args = JSON.parse(args);
        } catch {
          return refuse('Refused: the arguments are not valid JSON.');
        }
      }
      if (!isPlain(args)) return refuse('Refused: the arguments must be an object.');
      const out = handlers[name as GridToolName](args);
      if (typeof out === 'string') return refuse(out);
      record(name, out);
      return out;
    } catch (e) {
      return refuse(`Refused: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return {
    definitions,
    schema: () => {
      const s = engine.getState();
      return generateAISchema(s.columns, s.rawRows, Math.max(0, Math.min(5, Math.floor(options.sampleRows ?? 5))));
    },
    run,
  };
}
