import { expect, it } from 'vitest';
import { createTranslator } from '../components/grid/locale.js';

it('puts a value that holds $ patterns into a string unchanged', () => {
  const t = createTranslator();
  expect(t('announceSorted', { col: "Cost $& $' $$", dir: 'ascending' })).toContain("Cost $& $' $$");
});
