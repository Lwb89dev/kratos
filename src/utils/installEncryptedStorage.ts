/**
 * Import for its side effect, before the app itself.
 *
 * Imports run before any statement of the importing file. Installed from a statement of
 * index.js, the encryption came after every service had been created, and what those read or
 * wrote while loading went past it: ciphertext handed out as data, data stored in the clear
 * until the next sweep.
 */
import { installEncryptedAsyncStorage } from '../services/native/EncryptedAsyncStorageBridge';

installEncryptedAsyncStorage();
