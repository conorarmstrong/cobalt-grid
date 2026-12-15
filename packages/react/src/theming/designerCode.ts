/** The grid options the designer toggles. A value is only listed when it differs from the grid's own default. */
export interface DesignerGridOptions {
  showToolbar: boolean;
  showStatusBar: boolean;
  showFormulaBar: boolean;
  showFloatingFilters: boolean;
  showGroupPanel: boolean;
  enableRowSelection: boolean;
  enableColumnTotals: boolean;
  rowNumbers: boolean;
  showRowLines: boolean;
  showColumnLines: boolean;
  /** `undefined` leaves the theme's own stripes. */
  stripedRows: boolean | undefined;
}

/** What each option is when the grid is given nothing. */
export const GRID_DEFAULTS: DesignerGridOptions = {
  showToolbar: true,
  showStatusBar: true,
  showFormulaBar: false,
  showFloatingFilters: false,
  showGroupPanel: false,
  enableRowSelection: false,
  enableColumnTotals: false,
  rowNumbers: false,
  showRowLines: true,
  showColumnLines: true,
  stripedRows: undefined,
};

/** The options that differ from the grid's defaults, as the props to pass. */
export function gridPropsOf(options: DesignerGridOptions): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const k of Object.keys(GRID_DEFAULTS) as Array<keyof DesignerGridOptions>) {
    const v = options[k];
    if (v !== GRID_DEFAULTS[k] && v !== undefined) out[k] = v;
  }
  return out;
}

/** JSX text for the grid with the theme and the changed options. */
export function gridCode(props: Record<string, boolean>, themeVar = 'theme'): string {
  const lines = [`  {...${themeVar}.props}`, '  rows={rows}', '  columns={columns}', ...Object.entries(props).map(([k, v]) => (v ? `  ${k}` : `  ${k}={false}`))];
  return `<CobaltGrid\n${lines.join('\n')}\n/>`;
}

// The token overrides and the `createTheme` text are shared with the custom element's designer, in `@cobalt-grid/dom/theme`.
export { tokenOverrides, createThemeCode } from '@cobalt-grid/dom/theme';
