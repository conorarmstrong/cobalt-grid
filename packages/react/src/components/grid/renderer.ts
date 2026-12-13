/**
 * Which renderer draws each region of the grid. The shared DOM renderer (roadmap 3.9) is rolled out one region at a time
 * behind this internal option, and the existing React code stays the default until it is flipped.
 */
export interface RendererOptions {
  header?: 'dom' | 'react';
  /** The rows, pinned rows and the viewport. Grids with features the shared body does not draw yet keep the React body. */
  body?: 'dom' | 'react';
}

/** A test run sets this global to drive every grid with the shared renderer, so the suites run in both modes. */
export function defaultRenderer(): RendererOptions {
  return (globalThis as { __COBALT_RENDERER__?: RendererOptions }).__COBALT_RENDERER__ ?? {};
}
