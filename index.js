// MUST BE FIRST - Apply all global polyfills for React Native
import './src/utils/applyGlobalPolyfills';

// SECURITY HARDENING:
// 1. Encrypt 100% of AsyncStorage keys/values at rest with AndroidKeyStore AES-256-GCM
//    before any application module reads or writes storage. It must stay an import:
//    a call here would run only after ./src/App has loaded.
import './src/utils/installEncryptedStorage';

// 2. Neutralize verbose production logging & scrub sensitive tokens from logcat
import { scrubSensitiveLogString } from './src/utils/security';

if (!__DEV__) {
  const noop = () => {};
  console.log = noop;
  console.debug = noop;
  console.info = noop;

  const origWarn = console.warn.bind(console);
  const origError = console.error.bind(console);
  const scrubValue = (val) => {
    if (typeof val === 'string') return scrubSensitiveLogString(val);
    if (val instanceof Error) {
      return `${val.name || 'Error'}: ${scrubSensitiveLogString(String(val.message || ''))}`;
    }
    if (val && typeof val === 'object') {
      try {
        return scrubSensitiveLogString(JSON.stringify(val)).slice(0, 512);
      } catch {
        return '[Object]';
      }
    }
    return val;
  };
  const scrubArgs = (args) => args.map(scrubValue);
  console.warn = (...args) => origWarn(...scrubArgs(args));
  console.error = (...args) => origError(...scrubArgs(args));
}

import { registerRootComponent } from 'expo';
import { LogBox } from 'react-native';
import App from './src/App';

/**
 * Global error handlers to prevent white screen crashes
 */
const originalHandler = global.ErrorUtils?.getGlobalHandler?.();

if (global.ErrorUtils) {
  global.ErrorUtils.setGlobalHandler((error, isFatal) => {
    console.error('[GlobalErrorHandler] Caught error:', {
      message: scrubSensitiveLogString(String(error?.message || 'unknown')),
      isFatal: Boolean(isFatal),
    });

    if (originalHandler) {
      originalHandler(error, isFatal);
    }
  });
}

if (global.HermesInternal) {
  const promiseRejectionTrackingOptions = {
    allRejections: true,
    onUnhandled: (id, rejection) => {
      console.error('[UnhandledPromise] Rejection:', {
        id,
        reason: scrubSensitiveLogString(String(rejection?.message || rejection || 'unknown')),
      });
    },
    onHandled: () => {},
  };

  require('promise/setimmediate/rejection-tracking').enable(
    promiseRejectionTrackingOptions
  );
}

LogBox.ignoreLogs([
  'Non-serializable values were found in the navigation state',
  'Sending `onAnimatedValueUpdate` with no listeners registered',
]);

registerRootComponent(App);
