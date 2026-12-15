/**
 * NostrAuthProvider - Permanently Disabled (Zero-nsec Hardened)
 *
 * Local `nsec` sign-in and key generation have been removed by design.
 * Use AmberAuthProvider (NIP-55) or BunkerAuthProvider (NIP-46).
 */

import type { AuthResult } from '../../../types';

export class NostrAuthProvider {
  async signInPureNostr(_nsecInput: string): Promise<AuthResult> {
    return {
      success: false,
      error: 'Direct nsec login is disabled. Use Amber (NIP-55) or NIP-46 Bunker.',
    };
  }

  async signUpPureNostr(): Promise<AuthResult> {
    return {
      success: false,
      error: 'Local nsec generation is disabled. Use Amber (NIP-55) or NIP-46 Bunker.',
    };
  }
}

export default NostrAuthProvider;
