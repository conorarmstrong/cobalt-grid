import { getCellValue } from './data-pipeline.js';
import { cellText } from './rich-types.js';
import type { AuditGovernanceManager, GovernedProposal } from './audit-governance.js';
import type { ColumnDef, ColumnKey, GridRow, RowId } from './types.js';

// ==================== AI SUITE (SCHEMA, PROMPT ACTIONS, OUTPUT) ====================

export interface AIGridSchemaColumn {
  key: ColumnKey;
  title: string;
  dataType: string;
  editable: boolean;
  nullable: boolean;
  sampleValues: unknown[];
  options?: Array<string | number | boolean>;
  description?: string;
}

export interface AIGridSchema {
  schemaVersion: '1.0';
  rowCount: number;
  columns: AIGridSchemaColumn[];
  jsonSchema: {
    type: 'object';
    properties: Record<string, { type: string; description?: string; enum?: unknown[] }>;
  };
}

/**
 * Generates an LLM-ready AI Schema & JSON Schema descriptor from the grid's
 * columns and sample rows (compatible with OpenAI / Gemini / Anthropic tool calling).
 */
export function generateAISchema<T = Record<string, unknown>>(
  columns: ColumnDef<T>[],
  rows: GridRow<T>[],
  sampleLimit = 5
): AIGridSchema {
  // Only data rows describe the dataset; stop scanning as soon as enough are collected.
  const isData = (r: GridRow<T>) => !r.kind || r.kind === 'data';
  const sampleRows: GridRow<T>[] = [];
  let dataRowCount = 0;
  for (const r of rows) {
    if (!isData(r)) continue;
    dataRowCount++;
    if (sampleRows.length < sampleLimit) sampleRows.push(r);
  }
  const NULL_SCAN_LIMIT = 1000;
  const properties: AIGridSchema['jsonSchema']['properties'] = {};

  const schemaCols: AIGridSchemaColumn[] = columns.map((col) => {
    const samples = sampleRows
      // A masked column never gives its values to a model
      .map((r) => (col.dataType === 'masked' ? cellText(getCellValue(r, col), col) : getCellValue(r, col)))
      .filter((v) => v !== null && v !== undefined);

    let nullable = false;
    let scanned = 0;
    for (const r of rows) {
      if (!isData(r)) continue;
      const v = getCellValue(r, col);
      if (v === null || v === undefined || v === '') {
        nullable = true;
        break;
      }
      if (++scanned >= NULL_SCAN_LIMIT) break;
    }

    const jsonType =
      col.dataType === 'number' ||
      col.dataType === 'currency' ||
      col.dataType === 'percent' ||
      col.dataType === 'progress' ||
      col.dataType === 'rating'
        ? 'number'
        : col.dataType === 'boolean'
          ? 'boolean'
          : col.dataType === 'sparkline'
            ? 'array'
            : 'string';

    properties[col.key] = {
      type: jsonType,
      description: col.description ?? col.title,
      ...(col.options ? { enum: col.options.map((o) => o.value) } : {}),
    };

    return {
      key: col.key,
      title: col.title,
      dataType: col.dataType ?? 'text',
      editable: Boolean(col.editable),
      nullable,
      sampleValues: samples,
      options: col.options?.map((o) => o.value),
      description: col.description,
    };
  });

  return {
    schemaVersion: '1.0',
    rowCount: dataRowCount,
    columns: schemaCols,
    jsonSchema: {
      type: 'object',
      properties,
    },
  };
}

export interface AIPromptActionContext<T = Record<string, unknown>> {
  prompt: string;
  rows: GridRow<T>[];
  columns: ColumnDef<T>[];
  selectedRowIds: Set<RowId>;
  schema: AIGridSchema;
}

export interface AIPromptActionResult {
  summary: string;
  changes: Array<{ rowId: RowId; colKey: ColumnKey; before: unknown; after: unknown }>;
  outputText?: string;
}

export interface AIPromptAction<T = Record<string, unknown>> {
  id: string;
  label: string;
  description: string;
  run: (ctx: AIPromptActionContext<T>) => Promise<AIPromptActionResult> | AIPromptActionResult;
}

/**
 * Registry for governed AI Prompt Actions. Every action's mutations are
 * automatically routed through AuditGovernanceManager as a reviewable proposal.
 */
export class AIPromptActionRegistry<T = Record<string, unknown>> {
  #actions = new Map<string, AIPromptAction<T>>();

  public register(action: AIPromptAction<T>): void {
    this.#actions.set(action.id, action);
  }

  public list(): AIPromptAction<T>[] {
    return Array.from(this.#actions.values());
  }

  public async execute(
    actionId: string,
    ctx: Omit<AIPromptActionContext<T>, 'schema'>,
    governance?: AuditGovernanceManager
  ): Promise<{ result: AIPromptActionResult; proposal?: GovernedProposal }> {
    const action = this.#actions.get(actionId);
    if (!action) throw new Error(`Unknown AI Prompt Action: ${actionId}`);
    const schema = generateAISchema(ctx.columns, ctx.rows);
    const result = await action.run({ ...ctx, schema });
    const proposal =
      governance && result.changes && result.changes.length > 0
        ? governance.createAIProposal(action.label, result.summary, result.changes)
        : undefined;
    return { result, proposal };
  }
}

// ==================== CELL COLOR FILL & MERGE HELPERS ====================

export interface CellVisualStyle {
  background?: string;
  color?: string;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
}

export class CellFormatStore {
  #styles = new Map<string, CellVisualStyle>();
  #merges = new Map<string, { colSpan: number; rowSpan: number }>();

  #key(rowId: RowId, colKey: ColumnKey): string {
    // \u0001 cannot appear in a typical id/key, so ("a::b","c") and ("a","b::c") stay distinct.
    return `${String(rowId)}\u0001${colKey}`;
  }

  public setCellStyle(rowId: RowId, colKey: ColumnKey, style: CellVisualStyle): void {
    const k = this.#key(rowId, colKey);
    this.#styles.set(k, { ...this.#styles.get(k), ...style });
  }

  public getCellStyle(rowId: RowId, colKey: ColumnKey): CellVisualStyle | undefined {
    const style = this.#styles.get(this.#key(rowId, colKey));
    return style ? { ...style } : undefined;
  }

  public clearCellStyle(rowId: RowId, colKey: ColumnKey): void {
    this.#styles.delete(this.#key(rowId, colKey));
  }

  public mergeCells(rowIndex: number, colIndex: number, rowSpan: number, colSpan: number): void {
    const toSpan = (n: number) => (Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1);
    const rs = toSpan(rowSpan);
    const cs = toSpan(colSpan);
    if (rs === 1 && cs === 1) {
      this.#merges.delete(`${rowIndex}:${colIndex}`);
      return;
    }
    this.#merges.set(`${rowIndex}:${colIndex}`, { rowSpan: rs, colSpan: cs });
  }

  public unmergeCells(rowIndex: number, colIndex: number): void {
    this.#merges.delete(`${rowIndex}:${colIndex}`);
  }

  public getMerge(rowIndex: number, colIndex: number): { colSpan: number; rowSpan: number } | undefined {
    const m = this.#merges.get(`${rowIndex}:${colIndex}`);
    return m ? { ...m } : undefined;
  }
}
