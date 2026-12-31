/** Storage encryption must be installed by an import that comes before the app's own. */
import { readFileSync } from 'fs';
import { join } from 'path';

test('index.js installs storage encryption before loading the app', () => {
  const source = readFileSync(join(__dirname, '../../../index.js'), 'utf8');
  const imports = [...source.matchAll(/^import (?:.* from )?'([^']+)';/gm)].map((m) => m[1]);
  const install = imports.indexOf('./src/utils/installEncryptedStorage');
  expect(install).toBeGreaterThanOrEqual(0);
  expect(install).toBeLessThan(imports.indexOf('./src/App'));
  expect(imports.slice(0, install)).toEqual(['./src/utils/applyGlobalPolyfills']);
});
