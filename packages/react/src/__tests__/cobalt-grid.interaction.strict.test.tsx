import { driveStrict } from '../../test-support/interaction-mount';

// The interaction tests again, with the grid mounted inside React.StrictMode. Effects and ref callbacks run
// twice in development, as they will on the way to the shared renderer's create and destroy pairs.
driveStrict();
await import('./cobalt-grid.interaction.test');
