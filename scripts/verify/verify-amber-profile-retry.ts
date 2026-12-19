/**
 * Verify: after an Amber login that got no kind 0, the profile load is retried.
 * Run: npx tsx scripts/verify/verify-amber-profile-retry.ts
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { retryProfileLoad } from '../../src/services/auth/profileRetry';

let failed = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
};
const noSleep = async () => {};
const yes = async () => true;

(async () => {
  let calls = 0;
  let ok = await retryProfileLoad(async () => ++calls === 2, yes, [1, 1, 1], noSleep);
  check('stops after the first successful attempt', ok && calls === 2);

  calls = 0;
  ok = await retryProfileLoad(async () => (++calls, false), yes, [1, 1, 1], noSleep);
  check('gives up after every delay is used', !ok && calls === 3);

  calls = 0;
  ok = await retryProfileLoad(async () => (++calls, true), async () => false, [1], noSleep);
  check('does not fetch after sign-out / account switch', !ok && calls === 0);

  calls = 0;
  ok = await retryProfileLoad(
    async () => { if (++calls === 1) throw new Error('relay'); return true; },
    yes, [1, 1], noSleep
  );
  check('a thrown attempt is retried', ok && calls === 2);

  const root = join(__dirname, '../..');
  const ctx = readFileSync(join(root, 'src/contexts/AuthContext.tsx'), 'utf8');
  const amberFn = ctx.slice(ctx.indexOf('const signInWithAmber'), ctx.indexOf('const signOut'));
  check('signInWithAmber retries when given the fallback user',
    /AMBER_FALLBACK_NAME[\s\S]*retryProfileLoad\([\s\S]*refreshProfileInBackground\(npub\)/.test(amberFn));
  const provider = readFileSync(join(root, 'src/services/auth/providers/amberAuthProvider.ts'), 'utf8');
  check('provider uses the shared fallback name', provider.includes('name: AMBER_FALLBACK_NAME'));

  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
