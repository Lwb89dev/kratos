/**
 * Route map removal copy must not read like a guarantee (NIP-09 is a request).
 * Run: npx tsx scripts/verify/verify-route-map-removal-copy.ts
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
let failures = 0;
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!ok) failures++;
};

const ui = read('src/components/activity/routeMapRemovalUi.ts');
const surfaces = [
  'src/components/activity/routeMapRemovalUi.ts',
  'src/components/activity/WorkoutSummaryModal.tsx',
  'src/components/profile/tabs/UnifiedWorkoutsTab.tsx',
  'src/screens/PrivacyPolicyScreen.tsx',
];
const promises = [/['"`>]Remove route map from Nostr/, /text1: 'Route map removed'/, /confirm: 'Remove map'/];

for (const file of surfaces) {
  const src = read(file);
  check(!promises.some((re) => re.test(src)), `${file}: no guarantee-style removal copy`);
}
check(/REMOVE_MAP_LABEL = 'Request route map removal'/.test(ui), 'label says "Request"');
check(/not a guarantee/.test(ui), 'confirm dialog says "not a guarantee"');
check((ui.match(/text1: 'Removal requested'/g) || []).length === 2, 'both success toasts say "Removal requested"');
for (const file of surfaces.slice(1, 3)) {
  check(read(file).includes('REMOVE_MAP_LABEL'), `${file}: uses shared REMOVE_MAP_LABEL`);
}
check(/not a guarantee/.test(read('src/screens/PrivacyPolicyScreen.tsx')), 'Privacy Policy states the limit');

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
