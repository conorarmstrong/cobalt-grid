import { driveElement } from '../../test-support/interaction-mount';
import { preloadElementParts } from '../../test-support/element-parts';

// The interaction tests again, driving <cobalt-grid>. Tests that cannot pass yet are expected failures. See
// packages/react/test-support/interaction-mount.tsx and scripts/element-parity.mjs.
driveElement(process.env.CG_PARITY_RECORD === '1');
// The element loads its editing, selection and header code on demand. The tests are synchronous, so the code is loaded first,
// as it is on a page that has been open for a moment.
await preloadElementParts();
await import('./cobalt-grid.interaction.test');
