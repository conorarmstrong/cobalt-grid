# Angular

The [`@cobalt-grid/angular`](../../packages/angular/README.md) package is a standalone component over `<cobalt-grid>` with typed inputs, an output for every event, `[(rows)]`, cell templates and a safe server-side render. Use it unless you need to change the component. This page keeps a smaller version you can copy into your app instead. It wraps `<cobalt-grid>` with typed inputs, typed outputs and a safe server-side render.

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
  TemplateRef,
  ViewChild,
  ViewContainerRef,
  EmbeddedViewRef,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import type { ColumnDef, GridRow, RowId } from '@cobalt-grid/core';
import type { CobaltGridElement, ElementColumn, WebComponentTheme } from '@cobalt-grid/web-components';

type Data = Record<string, unknown>;

export interface CellEditDetail {
  rowId: RowId;
  colKey: string;
  value: unknown;
}

/** What a cell template receives: `let-value` is the cell value, `let-row="row"` is the row's data. */
export interface CellContext {
  $implicit: unknown;
  row: Data;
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
  /** Angular templates for cells, by column key. A column with a template draws it in every cell. */
  @Input() cellTemplates: Record<string, TemplateRef<CellContext>> = {};
  /** Template for the panel of an expanded master-detail row. It turns master-detail on. */
  @Input() detailTemplate: TemplateRef<{ $implicit: Data }> | null = null;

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
  private readonly cellViews = new Map<HTMLElement, EmbeddedViewRef<CellContext>>();

  constructor(
    @Inject(PLATFORM_ID) private readonly platformId: object,
    private readonly views: ViewContainerRef,
  ) {}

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
    this.applyDetail();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.ready) return;
    this.apply('columns' in changes || 'cellTemplates' in changes, 'rows' in changes);
    if ('detailTemplate' in changes) this.applyDetail();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    for (const view of this.cellViews.values()) view.destroy();
    this.cellViews.clear();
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
    if (columns) el.columns = this.withTemplates();
    // Skip the array that was just emitted through rowsChange. It is already in the grid.
    if (rows && this.rows !== this.lastEmitted) el.rows = this.rows;
  }

  /** Columns with a template get `mountCell` and `unmountCell`, so Angular owns what is inside the cell. */
  private withTemplates(): ColumnDef<Data>[] {
    return this.columns.map((col) => {
      const template = this.cellTemplates[col.key];
      if (!template) return col;
      const owned: ElementColumn<Data> = {
        ...col,
        mountCell: (host, params) => {
          const context: CellContext = { $implicit: params.value, row: params.row.data };
          const view = this.cellViews.get(host);
          if (view) {
            // The cell shows new data: the same view is updated
            Object.assign(view.context, context);
            view.detectChanges();
            return;
          }
          const created = this.views.createEmbeddedView(template, context);
          created.detectChanges();
          host.replaceChildren(...created.rootNodes);
          this.cellViews.set(host, created);
        },
        unmountCell: (host) => {
          this.cellViews.get(host)?.destroy();
          this.cellViews.delete(host);
        },
      };
      return owned;
    });
  }

  private applyDetail(): void {
    const el = this.element;
    const template = this.detailTemplate;
    if (!el) return;
    el.renderDetailRow = template
      ? (row, host) => {
          const view = this.views.createEmbeddedView(template, { $implicit: row.data });
          view.detectChanges();
          host.replaceChildren(...view.rootNodes);
          return () => view.destroy();
        }
      : null;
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

## Angular templates in cells

Give `cellTemplates` a template for each column that needs one. The element hands the cell over through `mountCell`, and the component creates an embedded view in it. The view is updated when the cell shows new data and destroyed when the cell is recycled. A cell with no template stays as cheap as before.

```ts
import { Component } from '@angular/core';
import type { ColumnDef } from '@cobalt-grid/core';
import { CobaltGridComponent } from './cobalt-grid.component';

@Component({
  selector: 'app-tickets',
  standalone: true,
  imports: [CobaltGridComponent],
  template: `
    <ng-template #statusCell let-value><strong>{{ value }}</strong></ng-template>
    <ng-template #detail let-row><p>{{ row.title }}</p></ng-template>
    <app-cobalt-grid
      [columns]="columns"
      [rows]="rows"
      [cellTemplates]="{ status: statusCell }"
      [detailTemplate]="detail"
    />
  `,
})
export class TicketsComponent {
  columns: ColumnDef<Record<string, unknown>>[] = [
    { key: 'title', title: 'Title' },
    { key: 'status', title: 'Status' },
  ];
  rows: unknown[] = [{ id: 1, title: 'Fix the login', status: 'open' }];
}
```

Pass `cellTemplates` as a stable object. A new object on every change detection would set the columns again each time. Define it once as a property of your component.

## Notes

- The wrapper sets `columns` and `rows` as properties, and only after the element is registered. Setting them earlier would hide the element's own accessors.
- `[(rows)]` receives the grid's rows, which are `GridRow` objects with an `id` and a `data` field. Pass them back unchanged.
- The element has no selection model, so there is no selection output.
- To listen for an event this component does not list, call `addEventListener` on the `element` getter. Use a template reference to the component to reach it.

## What was verified

The component source above is extracted from this page and compiled by `packages/web-components/src/__tests__/angular-guide.test.ts` with the TypeScript compiler API in strict mode. It is checked against the real `@cobalt-grid/core` and `@cobalt-grid/web-components` types and against small hand-written stand-ins for `@angular/core` and `@angular/common`.

That proves the code is internally type-correct. It does not prove it against the real Angular compiler. The template, the `CUSTOM_ELEMENTS_SCHEMA` handling, `[(rows)]` binding and server-side rendering have not been run in an Angular application. Try it in your own app and report any difference.
