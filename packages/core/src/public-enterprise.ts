// Part of `index.ts`. It is apart from `public-pipeline.ts` because the bundler chunks by file, and the
// grid loads that one at first while this one pulls in the row features.
export { createEnterprisePipelineHook, type EnterpriseLabels } from './enterprise-engine.js';
