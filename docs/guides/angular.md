# Angular

Cobalt Grid has no Angular package. A package would need the Angular toolchain to build. Copy the component below into your app instead. It wraps `<cobalt-grid>` with typed inputs, typed outputs and a safe server-side render.

The component is standalone. It uses decorators, so it works with every Angular version that supports standalone components.

## Install

```sh
npm install @cobalt-grid/core @cobalt-grid/web-components
```

## The component

Save this as `cobalt-grid.component.ts`.

```ts
import {
  AfterViewInit,
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  ElementRef,
  EventEmitter,
  Inject,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  PLATFORM_ID,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import type { ColumnDef, GridRow, RowId } from '@cobalt-grid/core';
import type { CobaltGridElement, WebComponentTheme } from '@cobalt-grid/web-components';

type Data = Record<string, unknown>;

export interface CellEditDetail {
  rowId: RowId;
  colKey: string;
  value: unknown;
}

@Component({
  selector: 'app-cobalt-grid',
  standalone: true,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <cobalt-grid
      #grid
      [attr.theme]="theme"
      [attr.height]="height"
      [attr.quick-search]="quickSearch"
      [attr.page-size]="pageSize"
      [attr.src]="src"
      [attr.pagination]="pagination ? '' : null"
      [attr.editable]="editable ? '' : null"
      (cobalt-cell-edit)="onCellEdit($any($event))"
      (cobalt-sort-change)="sortChange.emit($any($event).detail)"
      (cobalt-row-click)="rowClick.emit($any($event).detail)"
      (cobalt-filter-change)="filterChange.emit($any($event).detail)"
      (cobalt-rows-changed)="onRowsChanged()"
    ></cobalt-grid>
  `,
})
export class CobaltGridComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() columns: ColumnDef<Data>[] = [];
  @Input() rows: Array<Data | GridRow<Data>> = [];
  @Input() theme: WebComponentTheme | null = null;
  @Input() height: string | null = null;
  @Input() quickSearch: string | null = null;
  @Input() pageSize: number | null = null;
  @Input() src: string | null = null;
  @Input() pagination = false;
  @Input() editable = false;

  /** Two-way binding: use `[(rows)]="rows"`. */
  @Output() rowsChange = new EventEmitter<GridRow<Data>[]>();
  @Output() cellEdit = new EventEmitter<CellEditDetail>();
  @Output() sortChange = new EventEmitter<{ sortModel: unknown[] }>();
  @Output() rowClick = new EventEmitter<{ rowId: RowId; row: Data }>();
  @Output() filterChange = new EventEmitter<{ quickSearch: string; filters: unknown[] }>();

  @ViewChild('grid') private gridRef?: ElementRef<CobaltGridElement<Data>>;

  private ready = false;
  private destroyed = false;
  private lastEmitted: unknown = null;

  constructor(@Inject(PLATFORM_ID) private readonly platformId: object) {}

  /** The underlying element. Null on the server and before the view is ready. */
  get element(): CobaltGridElement<Data> | null {
    return this.ready ? (this.gridRef?.nativeElement ?? null) : null;
  }

  async ngAfterViewInit(): Promise<void> {
    // The element module extends HTMLElement when it loads, so it must not run on the server.
    if (!isPlatformBrowser(this.platformId)) return;
    await import('@cobalt-grid/web-components');
    await customElements.whenDefined('cobalt-grid');
    if (this.destroyed) return;
    this.ready = true;
    this.apply(true, true);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.ready) return;
    this.apply('columns' in changes, 'rows' in changes);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
  }

  exportCSV(): string {
    return this.need().exportCSV();
  }

  exportJSON(): string {
    return this.need().exportJSON();
  }

  setQuickSearch(query: string): void {
    this.need().setQuickSearch(query);
  }

  protected onCellEdit(event: CustomEvent<CellEditDetail>): void {
    this.cellEdit.emit(event.detail);
    this.publishRows();
  }

  protected onRowsChanged(): void {
    this.publishRows();
  }

  private publishRows(): void {
    const el = this.element;
    if (!el) return;
    this.lastEmitted = el.rows;
    this.rowsChange.emit(el.rows);
  }

  private apply(columns: boolean, rows: boolean): void {
    const el = this.element;
    if (!el) return;
    if (columns) el.columns = this.columns;
    // Skip the array that was just emitted through rowsChange. It is already in the grid.
    if (rows && this.rows !== this.lastEmitted) el.rows = this.rows;
  }

  private need(): CobaltGridElement<Data> {
    const el = this.element;
    if (!el) throw new Error('The grid is not ready. It only exists in the browser after the view loads.');
    return el;
  }
}
```

## Use it

```ts
import { Component } from '@angular/core';
import type { ColumnDef } from '@cobalt-grid/core';
import { CobaltGridComponent } from './cobalt-grid.component';

@Component({
  selector: 'app-orders',
  standalone: true,
  imports: [CobaltGridComponent],
  template: `
    <app-cobalt-grid
      theme="alpine"
      height="420px"
      [editable]="true"
      [columns]="columns"
      [(rows)]="rows"
      (cellEdit)="log($event)"
    />
  `,
})
export class OrdersComponent {
  columns: ColumnDef<Record<string, unknown>>[] = [
    { key: 'name', title: 'Name' },
    { key: 'qty', title: 'Qty', dataType: 'number' },
  ];
  rows: unknown[] = [
    { id: 1, name: 'Widgets', qty: 4 },
    { id: 2, name: 'Gadgets', qty: 9 },
  ];

  log(detail: unknown): void {
    console.log(detail);
  }
}
```

## Notes

- The wrapper sets `columns` and `rows` as properties, and only after the element is registered. Setting them earlier would hide the element's own accessors.
- `[(rows)]` receives the grid's rows, which are `GridRow` objects with an `id` and a `data` field. Pass them back unchanged.
- The element has no selection model, so there is no selection output.
- To listen for an event this component does not list, call `addEventListener` on the `element` getter. Use a template reference to the component to reach it.

## What was verified

The component source above is extracted from this page and compiled by `packages/web-components/src/__tests__/angular-guide.test.ts` with the TypeScript compiler API in strict mode. It is checked against the real `@cobalt-grid/core` and `@cobalt-grid/web-components` types and against small hand-written stand-ins for `@angular/core` and `@angular/common`.

That proves the code is internally type-correct. It does not prove it against the real Angular compiler. The template, the `CUSTOM_ELEMENTS_SCHEMA` handling, `[(rows)]` binding and server-side rendering have not been run in an Angular application. Try it in your own app and report any difference.
