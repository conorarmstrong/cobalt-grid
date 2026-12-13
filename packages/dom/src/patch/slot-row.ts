import type { CellSlot, SlotRow } from '../contracts/slots.js';
import type { RowKind } from '../contracts/model.js';

/** The framework content of one pool row. The host elements are the portal targets. */
export class SlotRowImpl<T> implements SlotRow<T> {
  readonly cells = new Map<string, CellSlot<T>>();
  pinnedHost: HTMLElement | null = null;
  rowHost: HTMLElement | undefined;
  iconHost: HTMLElement | undefined;
  icon: { params: unknown; rev: number } | undefined;
  row: { kind: 'groupRow' | 'detail' | 'fullWidth' | 'caption'; params: unknown; rev: number } | undefined;
  version = 0;
  epoch = -1;
  constructor(
    readonly id: string,
    readonly rowKind: RowKind,
    readonly host: HTMLElement
  ) {}
}
