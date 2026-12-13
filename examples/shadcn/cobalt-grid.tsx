'use client';

import { CobaltGrid, type CobaltGridProps } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

/**
 * Cobalt Grid with the look of your shadcn/ui theme. The colours come from your own tokens
 * (`--background`, `--border`, `--primary` and the rest), which the registry item maps onto the
 * grid's variables in your global stylesheet. It takes every `CobaltGrid` prop.
 */
export function DataGrid<T = Record<string, unknown>>({ className, theme = 'alpine', height = 400, ...props }: CobaltGridProps<T>) {
  return <CobaltGrid<T> theme={theme} height={height} className={['text-sm', className].filter(Boolean).join(' ')} {...props} />;
}

export type { CobaltGridColumn } from '@cobalt-grid/react';
