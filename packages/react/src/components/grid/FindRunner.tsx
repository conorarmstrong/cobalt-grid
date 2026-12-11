import { memo } from 'react';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import type { FindRunnerProps, UseFindOptions } from './useFind.js';
import { useFindRuntime } from './useFindRuntime.js';

/** Runs the find for a grid and hands what it shows back to the grid. It draws nothing. */
function FindRunnerInner<T>({ live, enabled, version, publish }: FindRunnerProps<T>) {
  // The grid draws again without this, so what it hands over is read when it is used
  const { engine, stateRef } = live.current;
  const options: UseFindOptions<T> = {
    engine,
    stateRef,
    enabled,
    version,
    getValue: (rowIndex, colIndex) => live.current.getValue(rowIndex, colIndex),
    scrollToCell: (rowIndex, colIndex) => live.current.scrollToCell(rowIndex, colIndex),
    focus: () => live.current.focus(),
  };
  const find = useFindRuntime<T>(options);
  useIsomorphicLayoutEffect(() => {
    publish(find);
  });
  return null;
}

export const FindRunner = memo(FindRunnerInner) as typeof FindRunnerInner;
