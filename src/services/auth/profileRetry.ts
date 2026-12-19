/**
 * Retry the kind 0 profile load after login.
 *
 * The Amber login fetches the profile right after Amber hands control back
 * to the app, often before the relays are connected. One failed fetch used to
 * leave the user as the generic "Amber User" until a manual refresh.
 */

/** Name AmberAuthProvider gives the user when no kind 0 came back. */
export const AMBER_FALLBACK_NAME = 'Amber User';

export const PROFILE_RETRY_DELAYS_MS: readonly number[] = [3000, 10000, 30000];

/**
 * True when the user object is still a placeholder fallback created before
 * Nostr relays returned a real kind 0 profile (e.g. "Amber User", "User ...",
 * or a synthetic `fallback_*` id).
 */
export function isFallbackProfileUser(
  user: { id?: string; name?: string } | null | undefined
): boolean {
  if (!user) return true;
  if (user.name === AMBER_FALLBACK_NAME) return true;
  if (typeof user.id === 'string' && user.id.startsWith('fallback_')) return true;
  if (typeof user.name === 'string' && /^User [a-z0-9]{6,}$/i.test(user.name)) return true;
  return false;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Wait, then try `attempt` once per delay until it returns true.
 * Stops early when `shouldContinue` returns false (signed out or switched
 * account). Resolves to whether an attempt succeeded.
 */
export async function retryProfileLoad(
  attempt: () => Promise<boolean>,
  shouldContinue: () => Promise<boolean>,
  delaysMs: readonly number[] = PROFILE_RETRY_DELAYS_MS,
  sleep: (ms: number) => Promise<void> = defaultSleep
): Promise<boolean> {
  for (const delay of delaysMs) {
    await sleep(delay);
    if (!(await shouldContinue())) return false;
    try {
      if (await attempt()) return true;
    } catch {
      // Try again after the next delay
    }
  }
  return false;
}
