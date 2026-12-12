import type { GridRow, TreeDataConfig } from '../types.js';

/** True when `treeConfig` is configured to read hierarchy from nested child arrays. */
export function hasNestedTreeSource<T>(
  treeConfig: Pick<TreeDataConfig<T>, 'enabled' | 'getDataPath' | 'parentIdField' | 'childrenField' | 'getSubRows'> | undefined
): boolean {
  return Boolean(
    treeConfig &&
      treeConfig.enabled &&
      !treeConfig.getDataPath &&
      !treeConfig.parentIdField &&
      (treeConfig.getSubRows || treeConfig.childrenField)
  );
}

/** Reads the direct child items of a row's data object when nested-list tree mode is configured. */
export function getNestedChildren<T>(
  data: T,
  treeConfig: Pick<TreeDataConfig<T>, 'childrenField' | 'getSubRows'>
): readonly T[] | null {
  if (data === null || data === undefined || typeof data !== 'object') return null;
  const raw = treeConfig.getSubRows
    ? treeConfig.getSubRows(data)
    : treeConfig.childrenField
      ? (data as Record<string, unknown>)[treeConfig.childrenField]
      : undefined;
  return Array.isArray(raw) && raw.length > 0 ? (raw as readonly T[]) : null;
}
