/**
 * Device and app diagnostics helpers (Requirement 14.1, design §10.6).
 * No sensitive data — only public build metadata and queue stats.
 */
import { createSafeStorage } from '@/core/storage/safeStorage';
import { API_VERSION } from '@/core/api/apiClient';
import { FIREBASE_CONFIG } from '@/config';

const storage = createSafeStorage({ id: 'dajaj-finance-diagnostics' });
const LAST_SYNC_KEY = 'last_successful_sync';
const DEVICE_ID_KEY = 'device_id';

// Keep in step with the store builds: iOS MARKETING_VERSION / CURRENT_PROJECT_VERSION
// and Android versionName / versionCode.
export const APP_VERSION = '1.0';
export const BUILD_NUMBER = '3';
// Release builds (TestFlight / App Store) are production unless APP_ENV says otherwise,
// so debug logging (request details) is off on staff phones.
export const ENVIRONMENT = (process.env.APP_ENV ?? (__DEV__ ? 'development' : 'production')) as 'development' | 'staging' | 'production';
export const FIREBASE_PROJECT = FIREBASE_CONFIG.projectId;
export { API_VERSION };

/**
 * Stable device identifier — generated once on first run, persisted in MMKV.
 * NOT a hardware identifier; intentionally opaque. Used only for offline queue
 * diagnostics (Requirement 10.3), never for analytics or tracking.
 */
export function getDeviceId(): string {
  const existing = storage.getString(DEVICE_ID_KEY);
  if (existing) return existing;
  // Generate a random ID — Math.random is sufficient for local diagnostics (not security-sensitive)
  const id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  storage.set(DEVICE_ID_KEY, id);
  return id;
}

export function getLastSuccessfulSync(): string | null {
  return storage.getString(LAST_SYNC_KEY) ?? null;
}

export function recordSuccessfulSync(): void {
  storage.set(LAST_SYNC_KEY, new Date().toISOString());
}
