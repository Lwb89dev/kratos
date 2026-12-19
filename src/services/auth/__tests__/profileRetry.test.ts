import {
  AMBER_FALLBACK_NAME,
  isFallbackProfileUser,
  retryProfileLoad,
} from '../profileRetry';

describe('profileRetry & fallback profile detection', () => {
  test('isFallbackProfileUser identifies Amber, startup fallback, and null users', () => {
    expect(isFallbackProfileUser(null)).toBe(true);
    expect(isFallbackProfileUser(undefined)).toBe(true);
    expect(isFallbackProfileUser({ id: 'npub1abc', name: AMBER_FALLBACK_NAME })).toBe(true);
    expect(isFallbackProfileUser({ id: 'fallback_1234567890', name: 'Anything' })).toBe(true);
    expect(isFallbackProfileUser({ id: 'nostr_1234567890', name: 'User 1a2b3c4d' })).toBe(true);

    expect(
      isFallbackProfileUser({ id: 'nostr_1234567890', name: 'Vaeringr' })
    ).toBe(false);
    expect(
      isFallbackProfileUser({ id: 'nostr_1234567890', name: 'User' })
    ).toBe(false);
  });

  test('retryProfileLoad retries until profile resolves and respects sign-out guard', async () => {
    const noSleep = async () => {};
    let attempts = 0;

    const ok = await retryProfileLoad(
      async () => ++attempts === 2,
      async () => true,
      [1, 1, 1],
      noSleep
    );
    expect(ok).toBe(true);
    expect(attempts).toBe(2);

    attempts = 0;
    const cancelled = await retryProfileLoad(
      async () => (++attempts, true),
      async () => false,
      [1, 1],
      noSleep
    );
    expect(cancelled).toBe(false);
    expect(attempts).toBe(0);
  });
});
