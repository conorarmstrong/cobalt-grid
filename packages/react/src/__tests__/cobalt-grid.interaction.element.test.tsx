import { driveElement } from '../../test-support/interaction-mount';

// The interaction tests again, driving <cobalt-grid>. Tests that cannot pass yet are expected failures. See
// packages/react/test-support/interaction-mount.tsx and scripts/element-parity.mjs.
driveElement(process.env.CG_PARITY_RECORD === '1');
await import('./cobalt-grid.interaction.test');
