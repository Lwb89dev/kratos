/**
 * AuthContext - Single source of truth for authentication state
 * iOS-inspired authentication management with React Context
 */

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthService } from '../services/auth/authService';
import { getUserNostrIdentifiers } from '../utils/nostr';
import { DirectNostrProfileService } from '../services/user/directNostrProfileService';
import unifiedCache from '../services/cache/UnifiedNostrCache';
import { CacheKeys } from '../constants/cacheTTL';
import type { User } from '../types';
import { PerformanceLogger } from '../utils/PerformanceLogger';
import { NostrFetchLogger } from '../utils/NostrFetchLogger';
import { UnifiedSigningService } from '../services/auth/UnifiedSigningService';
import {
  AMBER_FALLBACK_NAME,
  isFallbackProfileUser,
  retryProfileLoad,
} from '../services/auth/profileRetry';

// Authentication state interface
interface AuthState {
  isInitializing: boolean;
  isAuthenticated: boolean | null;
  currentUser: User | null;
  connectionStatus: string;
  isConnected: boolean;
  initError: string | null;
}

// Authentication actions interface (External signers ONLY — zero local nsec)
interface AuthActions {
  signInWithAmber: () => Promise<{ success: boolean; error?: string }>;
  signInWithBunker: (bunkerUri: string) => Promise<{ success: boolean; error?: string }>;
  signOut: () => Promise<void>;
  refreshAuthentication: () => Promise<void>;
  checkStoredCredentials: () => Promise<void>;
}

// Combined context interface
interface AuthContextType extends AuthState, AuthActions {}

// Create context
const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Provider props
interface AuthProviderProps {
  children: React.ReactNode;
}

// A storage read that throws on launch must not look like "signed out":
// the Login screen would offer "Start", which makes a new key over the old one.
const readNpubWithRetry = async (): Promise<string | null> => {
  try {
    return await AsyncStorage.getItem('@runstr:npub');
  } catch (error) {
    console.warn('⚠️ AuthContext: npub read failed, retrying once:', error);
    await new Promise((resolve) => setTimeout(resolve, 500));
    return AsyncStorage.getItem('@runstr:npub');
  }
};

// AuthProvider component - manages all authentication state
export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  // Authentication state (like iOS @Published properties)
  const [isInitializing, setIsInitializing] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [connectionStatus, setConnectionStatus] = useState(
    'Connecting to Nostr...'
  );
  const [isConnected, setIsConnected] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  // Track cache subscription to prevent leaks on repeated calls
  const cacheUnsubscribeRef = useRef<(() => void) | null>(null);

  /**
   * Refresh profile in background without blocking. Resolves to whether a
   * profile was applied. With `expectedNpub`, a profile that arrives after a
   * sign-out or account switch is dropped.
   */
  const refreshProfileInBackground = useCallback(async (
    expectedNpub?: string
  ): Promise<boolean> => {
    try {
      const directUser =
        await DirectNostrProfileService.getCurrentUserProfile();
      if (
        expectedNpub &&
        (await AsyncStorage.getItem('@runstr:npub')) !== expectedNpub
      ) {
        return false;
      }
      if (directUser) {
        const user: User = {
          id: directUser.id,
          name: directUser.name,
          email: directUser.email,
          npub: directUser.npub,
          role: directUser.role || 'member',
          teamId: directUser.teamId,
          currentTeamId: directUser.currentTeamId,
          createdAt: directUser.createdAt,
          lastSyncAt: directUser.lastSyncAt,
          bio: directUser.bio,
          website: directUser.website,
          picture: directUser.picture,
          banner: directUser.banner,
          lud16: directUser.lud16,
          displayName: directUser.displayName,
        };

        setCurrentUser(user);

        // Update cache
        const { appCache } = await import('../utils/cache');
        await appCache.set('current_user_profile', user, 5 * 60 * 1000);
        return true;
      }
      return false;
    } catch (error) {
      // Silent fail for background refresh
      return false;
    }
  }, []);

  /**
   * Check for stored credentials (FAST - no network calls)
   * Profile loaded from UnifiedCache (prefetched by SplashInit)
   */
  const checkStoredCredentials = useCallback(async (): Promise<void> => {
    NostrFetchLogger.start('AuthContext.checkStoredCredentials');
    try {
      // Security hardening: purge any legacy local nsec from older builds before restoring session
      const purgedLegacy = await AuthService.purgeLegacyNsecSessions();
      if (purgedLegacy) {
        setIsAuthenticated(false);
        setCurrentUser(null);
        NostrFetchLogger.end('AuthContext.checkStoredCredentials', 0, 'legacy nsec purged');
        return;
      }

      const authMethod = await UnifiedSigningService.getInstance().getAuthMethod();
      const storedNpub = authMethod ? await readNpubWithRetry() : null;

      if (storedNpub) {
        // FAST: Set authenticated state immediately
        setIsAuthenticated(true);
        setConnectionStatus('Loading...');

        // Get user identifiers
        const identifiers =
          (await getUserNostrIdentifiers()) ?? (await getUserNostrIdentifiers());
        if (!identifiers) {
          console.warn('⚠️ AuthContext: No user identifiers');
          setIsAuthenticated(false);
          setCurrentUser(null);
          NostrFetchLogger.end('AuthContext.checkStoredCredentials', 0, 'no identifiers');
          return;
        }

        const { hexPubkey } = identifiers;

        if (!hexPubkey) {
          console.warn('⚠️ AuthContext: No hex pubkey in identifiers');
          setIsAuthenticated(false);
          setCurrentUser(null);
          NostrFetchLogger.end('AuthContext.checkStoredCredentials', 0, 'no hex pubkey');
          return;
        }

        // ✅ PROFILE CACHE FIX: Try memory cache first (instant)
        let cachedUser = unifiedCache.getCached<User>(
          CacheKeys.USER_PROFILE(hexPubkey)
        );

        // ✅ PERFORMANCE FIX: If memory cache empty, try AsyncStorage (no artificial timeout)
        if (!cachedUser) {
          console.log(
            '⚡ AuthContext: Memory cache miss, checking AsyncStorage...'
          );
          try {
            PerformanceLogger.start(
              'AuthContext: getCachedAsync (AsyncStorage read)',
              1
            );
            cachedUser = await unifiedCache.getCachedAsync<User>(
              CacheKeys.USER_PROFILE(hexPubkey)
            );
            PerformanceLogger.end(
              'AuthContext: getCachedAsync (AsyncStorage read)'
            );
            if (cachedUser) {
              console.log('✅ AuthContext: Loaded user from AsyncStorage');
            }
          } catch (asyncCacheError) {
            console.warn(
              '⚠️ AuthContext: AsyncStorage cache check failed:',
              asyncCacheError
            );
          }
        } else {
          console.log(
            '⚡ AuthContext: Loaded user from memory cache (instant)'
          );
        }

        if (cachedUser) {
          NostrFetchLogger.cacheHit('AuthContext.checkStoredCredentials', 'user profile');
          setCurrentUser(cachedUser);
          setIsConnected(true);
          setConnectionStatus('Connected');
          NostrFetchLogger.end('AuthContext.checkStoredCredentials', 1, 'cached user');

          // Subscribe to profile updates (cleanup previous subscription first)
          cacheUnsubscribeRef.current?.();
          cacheUnsubscribeRef.current = unifiedCache.subscribe(
            CacheKeys.USER_PROFILE(hexPubkey),
            (updatedUser: unknown) => {
              console.log('🔄 AuthContext: User profile updated from cache');
              setCurrentUser(updatedUser as User ?? null);
            }
          );

          // If a fallback profile (e.g. "Amber User") was cached from an earlier
          // offline/raced launch, retry loading kind 0 in background.
          if (isFallbackProfileUser(cachedUser)) {
            void retryProfileLoad(
              () => refreshProfileInBackground(storedNpub),
              async () => (await AsyncStorage.getItem('@runstr:npub')) === storedNpub
            );
          }
        } else {
          NostrFetchLogger.cacheMiss('AuthContext.checkStoredCredentials', 'user profile');
          // ✅ ANDROID FIX: If no cached user, load from Nostr with timeout protection
          console.log(
            '⚠️ AuthContext: No cached user - fetching from Nostr...'
          );
          setIsConnected(true);
          setConnectionStatus('Loading profile...');

          // ✅ ANDROID FIX: Set fallback user immediately, upgrade when profile loads
          const fallbackUser: User = {
            id: 'fallback_' + hexPubkey.slice(-10),
            npub: storedNpub,
            name: 'User ' + storedNpub.slice(5, 13),
            email: '',
            role: 'member',
            createdAt: new Date().toISOString(),
          } as User;

          setCurrentUser(fallbackUser);

          // Try to upgrade to full profile in background (non-blocking), and if
          // relays are still connecting on cold start, retry with backoff.
          NostrFetchLogger.end('AuthContext.checkStoredCredentials', 1, 'fallback user');
          loadUserProfile()
            .then((loaded) => {
              if (!loaded) {
                void retryProfileLoad(
                  () => refreshProfileInBackground(storedNpub),
                  async () => (await AsyncStorage.getItem('@runstr:npub')) === storedNpub
                );
              }
            })
            .catch((err) => {
              console.warn(
                '⚠️ AuthContext: Profile upgrade failed, scheduling retry:',
                err
              );
              void retryProfileLoad(
                () => refreshProfileInBackground(storedNpub),
                async () => (await AsyncStorage.getItem('@runstr:npub')) === storedNpub
              );
            });
        }
      } else {
        setIsAuthenticated(false);
        setCurrentUser(null);
        NostrFetchLogger.end('AuthContext.checkStoredCredentials', 0, 'no stored npub');
      }
    } catch (error) {
      NostrFetchLogger.error('AuthContext.checkStoredCredentials', error as Error);
      console.error(
        '❌ AuthContext: Error checking stored credentials:',
        error
      );
      setIsAuthenticated(false);
      setCurrentUser(null);
    }
  }, [refreshProfileInBackground]);

  /**
   * Load user profile asynchronously (called after initial render)
   * Uses global NDK instance for Nostr operations.
   * Resolves to true when a real (non-fallback) Nostr profile is applied.
   */
  const loadUserProfile = async (): Promise<boolean> => {
    NostrFetchLogger.start('AuthContext.loadUserProfile');
    try {
      setConnectionStatus('Loading profile...');

      // Check if NDK was pre-initialized
      const preInitializedNDK = (global as any).preInitializedNDK;
      if (preInitializedNDK) {
        console.log('✅ Using pre-initialized NDK instance');
      }

      // Try to load from cache first
      const { appCache } = await import('../utils/cache');
      const cachedUser = await appCache.get<User>('current_user_profile');

      if (cachedUser) {
        NostrFetchLogger.cacheHit('AuthContext.loadUserProfile', 'appCache');
        // Show cached user immediately for fast startup
        setCurrentUser(cachedUser);
        setIsConnected(true);
        setConnectionStatus('Connected');

        // ALWAYS fetch fresh Nostr profile data to get bio, picture, banner
        console.log('📡 Fetching fresh Nostr profile data...');
        try {
          const directUser =
            await DirectNostrProfileService.getCurrentUserProfile();
          if (directUser) {
            // Merge fresh Nostr data with cached user
            const updatedUser: User = {
              ...cachedUser,
              bio: directUser.bio,
              website: directUser.website,
              picture: directUser.picture,
              banner: directUser.banner,
              lud16: directUser.lud16,
              displayName: directUser.displayName || cachedUser.displayName,
              name: directUser.name || cachedUser.name,
            };

            console.log('✅ Updated user with fresh Nostr profile data:', {
              hasBio: !!updatedUser.bio,
              hasPicture: !!updatedUser.picture,
              hasBanner: !!updatedUser.banner,
              displayName: updatedUser.displayName,
            });

            setCurrentUser(updatedUser);
            // Update cache with fresh data
            await appCache.set(
              'current_user_profile',
              updatedUser,
              5 * 60 * 1000
            );
            NostrFetchLogger.end('AuthContext.loadUserProfile', 1, 'from cache + refresh');
            return !isFallbackProfileUser(updatedUser);
          }
        } catch (error) {
          console.warn('⚠️ Failed to fetch fresh profile data:', error);
          // Continue with cached data
        }

        NostrFetchLogger.end('AuthContext.loadUserProfile', 1, 'from cache');
        return !isFallbackProfileUser(cachedUser);
      }

      // No cache, load from Nostr
      NostrFetchLogger.cacheMiss('AuthContext.loadUserProfile', 'appCache');
      let directUser = null;

      try {
        directUser = await DirectNostrProfileService.getCurrentUserProfile();
      } catch (profileError) {
        console.warn('⚠️  Profile load failed, using fallback');
        directUser = await DirectNostrProfileService.getFallbackProfile();
      }

      if (directUser) {
        const user: User = {
          id: directUser.id,
          name: directUser.name,
          email: directUser.email,
          npub: directUser.npub,
          role: directUser.role || 'member',
          teamId: directUser.teamId,
          currentTeamId: directUser.currentTeamId,
          createdAt: directUser.createdAt,
          lastSyncAt: directUser.lastSyncAt,
          bio: directUser.bio,
          website: directUser.website,
          picture: directUser.picture,
          banner: directUser.banner,
          lud16: directUser.lud16,
          displayName: directUser.displayName,
        };

        setCurrentUser(user);
        setIsConnected(true);
        setConnectionStatus('Connected');

        // Cache the profile
        await appCache.set('current_user_profile', user, 5 * 60 * 1000);
        NostrFetchLogger.end('AuthContext.loadUserProfile', 1, 'from Nostr');
        return !isFallbackProfileUser(user);
      } else {
        // No kind 0 came back (relays still connecting, timeout, or the
        // account never published one). The keys are still on the phone, so
        // stay signed in with the fallback user; a later refresh upgrades it.
        // Signing out here sent people to Login after a long time away.
        NostrFetchLogger.end('AuthContext.loadUserProfile', 0, 'no profile found');
        return false;
      }
    } catch (error) {
      // Same: a failed profile fetch is not a reason to leave the app
      NostrFetchLogger.error('AuthContext.loadUserProfile', error as Error);
      console.warn('⚠️ Error loading profile, keeping current user:', error);
      return false;
    }
  };

  /**
   * Sign in with NIP-46 Remote Bunker (`bunker://...`) — private key stays on remote signer
   */
  const signInWithBunker = useCallback(
    async (bunkerUri: string): Promise<{ success: boolean; error?: string }> => {
      try {
        setConnectionStatus('Connecting to NIP-46 Bunker...');
        const result = await AuthService.signInWithBunker(bunkerUri);

        if (!result.success || !result.user) {
          return { success: false, error: result.error };
        }

        await AsyncStorage.setItem('@runstr:is_new_signup', 'false');
        setIsAuthenticated(true);
        setTimeout(() => {
          setCurrentUser(result.user ?? null);
        }, 100);
        setIsConnected(true);
        setConnectionStatus('Connected');
        setInitError(null);

        try {
          const { appCache } = await import('../utils/cache');
          await appCache.set('current_user_profile', result.user, 5 * 60 * 1000);
        } catch {}

        if (isFallbackProfileUser(result.user) && result.user.npub) {
          const npub = result.user.npub;
          void retryProfileLoad(
            () => refreshProfileInBackground(npub),
            async () => (await AsyncStorage.getItem('@runstr:npub')) === npub
          );
        }

        return { success: true };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Bunker Sign-In failed',
        };
      }
    },
    [refreshProfileInBackground]
  );

  /**
   * Sign in with Amber - uses external key management
   */
  const signInWithAmber = useCallback(async (): Promise<{
    success: boolean;
    error?: string;
  }> => {
    try {
      console.log('🟠 AuthContext: Starting Amber Sign-In process...');
      setConnectionStatus('Authenticating with Amber...');

      // Use AuthService for Amber authentication
      const result = await AuthService.signInWithAmber();

      if (!result.success || !result.user) {
        console.error(
          '❌ AuthContext: Amber authentication failed:',
          result.error
        );
        return { success: false, error: result.error };
      }

      console.log(
        '✅ AuthContext: Amber authentication successful - updating state'
      );

      // Direct state updates (like iOS app)
      setIsAuthenticated(true);
      setConnectionStatus('Loading your fitness journey...');

      // Start loading profile in background while showing splash
      setTimeout(() => {
        setCurrentUser(result.user ?? null);
      }, 100);
      setIsConnected(true);
      setConnectionStatus('Connected');
      setInitError(null);

      // Initialize signer on GlobalNDK (belt & suspenders backup)
      try {
        const signer = await UnifiedSigningService.getInstance().getSigner();
        if (signer) {
          const { GlobalNDKService } = await import(
            '../services/nostr/GlobalNDKService'
          );
          const ndk = await GlobalNDKService.getInstance();
          ndk.signer = signer;
          console.log(
            '✅ AuthContext: Set Amber signer on GlobalNDK after login'
          );
        }
      } catch (signerError) {
        console.error(
          '⚠️ AuthContext: Failed to set signer on GlobalNDK:',
          signerError
        );
        // Don't fail the login if signer setup fails - UnifiedSigningService will handle it
      }

      // Cache the profile
      const { appCache } = await import('../utils/cache');
      await appCache.set('current_user_profile', result.user, 5 * 60 * 1000);

      // The login-time kind 0 fetch often loses the race with the relay
      // connection, leaving the generic fallback user. Retry in background.
      if (result.user.name === AMBER_FALLBACK_NAME) {
        const npub = result.user.npub;
        void retryProfileLoad(
          () => refreshProfileInBackground(npub),
          async () => (await AsyncStorage.getItem('@runstr:npub')) === npub
        );
      }

      return { success: true };
    } catch (error) {
      console.error('❌ AuthContext: Amber Sign-In error:', error);
      const errorMessage =
        error instanceof Error ? error.message : 'Amber Sign-In failed';
      return { success: false, error: errorMessage };
    }
  }, [refreshProfileInBackground]);

  /**
   * Sign out - clear all authentication state
   * Similar to iOS signOut() method
   */
  const signOut = useCallback(async (): Promise<void> => {
    console.log('🔓 AuthContext: Starting sign out process...');

    // CRITICAL: Set state FIRST to trigger navigation immediately
    // This ensures user sees Login screen even if cleanup takes time
    setIsAuthenticated(false);
    setCurrentUser(null);
    setIsConnected(false);
    setConnectionStatus('Disconnected');
    setInitError(null);

    console.log('✅ AuthContext: State cleared - navigation should happen now');

    // Do cleanup in the background (non-blocking)
    try {
      // Remove the verification code older versions stored
      await AsyncStorage.multiRemove([
        '@runstr:verification_code',
        '@runstr:verification_version',
      ]);

      // Clear storage and caches
      await AuthService.signOut();
      console.log('✅ AuthContext: Sign out cleanup complete');
    } catch (error) {
      console.error('❌ AuthContext: Sign out cleanup error:', error);
      // State already cleared, so user is logged out regardless
    }
  }, []);

  /**
   * Refresh authentication - re-check stored credentials
   * This is what LoginScreen will call after successful login
   */
  const refreshAuthentication = useCallback(async (): Promise<void> => {
    console.log('🔄 AuthContext: Refreshing authentication state...');
    await checkStoredCredentials();
  }, [checkStoredCredentials]);

  /**
   * Initialize authentication on app startup
   * Checks for stored credentials and auto-authenticates if found
   */
  useEffect(() => {
    const initializeAuth = async () => {
      try {
        await checkStoredCredentials();
      } catch (error) {
        console.error('❌ AuthContext: Initialization failed:', error);
        setInitError(
          error instanceof Error ? error.message : 'Initialization failed'
        );
      } finally {
        setIsInitializing(false);
      }
    };

    initializeAuth();

    return () => {
      // Cleanup cache subscription on unmount
      cacheUnsubscribeRef.current?.();
    };
  }, [checkStoredCredentials]);

  // Context value - memoized to prevent unnecessary re-renders
  // This prevents cascading re-renders when context consumers check for changes
  const contextValue = useMemo<AuthContextType>(
    () => ({
      // State
      isInitializing,
      isAuthenticated,
      currentUser,
      connectionStatus,
      isConnected,
      initError,

      // Actions (already stable via useCallback)
      signInWithAmber,
      signInWithBunker,
      signOut,
      refreshAuthentication,
      checkStoredCredentials,
    }),
    [
      isInitializing,
      isAuthenticated,
      currentUser,
      connectionStatus,
      isConnected,
      initError,
      signInWithAmber,
      signInWithBunker,
      signOut,
      refreshAuthentication,
      checkStoredCredentials,
    ]
  );

  return (
    <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>
  );
};

// Custom hook to use auth context
export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

// Export for convenience
export type { AuthContextType, AuthState, AuthActions };
