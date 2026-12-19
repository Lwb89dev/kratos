import fs from 'fs';
import path from 'path';

const mockVaultStore = new Map<string, string>();
jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  NativeModules: {
    KratosCrypto: {
      writeVaultItem: jest.fn(async (key: string, plaintext: string) => {
        mockVaultStore.set(key, plaintext);
        return true;
      }),
      readVaultItem: jest.fn(async (key: string) => mockVaultStore.get(key) ?? null),
      deleteVaultItem: jest.fn(async (key: string) => {
        mockVaultStore.delete(key);
        return true;
      }),
    },
  },
}));

import {
  LOCAL_BODY_PROFILE_VAULT_KEY,
  localBodyProfileService,
} from '../LocalBodyProfileService';
import { buildRun1301 } from '../../nostr/run1301';

describe('LocalBodyProfileService — strictly on-device, zero-Nostr invariant', () => {
  beforeEach(async () => {
    mockVaultStore.clear();
    localBodyProfileService.resetCache();
    await localBodyProfileService.clear();
  });

  it('persists, reloads, and erases strictly via encrypted local vault', async () => {
    expect(await localBodyProfileService.load(true)).toBeNull();

    const saved = await localBodyProfileService.save({
      sex: 'male',
      weightKg: 78,
      heightCm: 181,
      ageYears: 36,
    });
    expect(saved.indices.bmi).toBeCloseTo(23.8, 1);

    localBodyProfileService.resetCache();
    const reloaded = await localBodyProfileService.load(true);
    expect(reloaded).not.toBeNull();
    expect(reloaded?.weightKg).toBe(78);
    expect(reloaded?.sex).toBe('male');

    await localBodyProfileService.clear();
    expect(localBodyProfileService.getCachedProfile()).toBeNull();
    expect(await localBodyProfileService.load(true)).toBeNull();
  });

  it('never leaks body profile fields into any Nostr publisher or NIP-44 backup module', () => {
    const srcRoot = path.resolve(__dirname, '../../..');
    const nostrFiles = [
      'services/nostr/NostrProfilePublisher.ts',
      'services/nostr/run1301.ts',
      'services/nostr/publishRun.ts',
      'services/nostr/workoutPublishingService.ts',
      'services/backup/BackupService.ts',
      'services/backup/RestoreService.ts',
    ];
    const forbiddenPatterns = [
      'LocalBodyProfileService',
      LOCAL_BODY_PROFILE_VAULT_KEY,
      'kratos_body_profile',
      'bodyProfileMetrics',
      'bmrKcal',
      'leanBodyMassKg',
      'estimatedBodyFatPct',
    ];

    for (const rel of nostrFiles) {
      const content = fs.readFileSync(path.join(srcRoot, rel), 'utf8');
      for (const token of forbiddenPatterns) {
        expect(content).not.toContain(token);
      }
    }
  });

  it('emits zero biometric/body-profile tags in kind 1301 Nostr workout events', async () => {
    await localBodyProfileService.save({
      sex: 'female',
      weightKg: 58,
      heightCm: 166,
      ageYears: 29,
    });

    const event = buildRun1301(
      {
        id: 'wk-privacy-check-1',
        userId: 'npub1test',
        type: 'running',
        source: 'gps_tracker',
        duration: 1800,
        distance: 5000,
        calories: 320,
        startTime: '2026-12-19T08:00:00Z',
        endTime: '2026-12-19T08:30:00Z',
        syncedAt: '2026-12-19T08:30:00Z',
        includeRouteMap: false,
      },
      '0.2.0'
    );

    const tagNames = new Set(event.tags.map((t) => t[0]));
    for (const forbidden of ['weight', 'height', 'age', 'sex', 'gender', 'bmi', 'bmr', 'body_fat']) {
      expect(tagNames.has(forbidden)).toBe(false);
    }
    expect(JSON.stringify(event)).not.toContain('female');
    expect(JSON.stringify(event)).not.toContain('166');
  });
});
