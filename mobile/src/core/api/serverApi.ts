/**
 * Calls the same server API the website uses (/api/...), signed in as the
 * current user. Business logic lives on the server (services/) and in
 * repo-root shared/; screens only call this and display.
 *
 *   const { staff } = await serverApi<{ staff: StaffMember[] }>('GET', '/staff');
 */
import { BACKEND_URL } from '@/config';
import { getFirebaseAuth } from '@/core/firebase/firebaseClient';
import { logger, nextRequestId } from '@/core/logging/logger';

export async function currentIdToken(): Promise<string> {
  const auth = getFirebaseAuth();
  let user = auth.currentUser;
  if (!user) {
    user = await new Promise((resolve) => {
      const unsub = auth.onAuthStateChanged((u) => {
        unsub();
        resolve(u);
      });
    });
  }
  const token = await user?.getIdToken();
  if (!token) throw new Error('Not signed in.');
  return token;
}

type Query = Record<string, string | number | boolean | undefined | null>;

export async function serverApi<T>(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: object, query?: Query): Promise<T> {
  const qs = query
    ? Object.entries(query)
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&')
    : '';
  const url = `${BACKEND_URL}/api${path}${qs ? `?${qs}` : ''}`;
  const token = await currentIdToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Auth-Token': `Bearer ${token}` };
  const id = nextRequestId();
  logger.network.request(id, method, url, headers, body);
  const started = Date.now();
  const res = await fetch(url, { method, headers, body: body && method !== 'GET' ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data: { success?: boolean; message?: string } & Record<string, unknown>;
  try {
    data = JSON.parse(text);
  } catch {
    logger.network.response(id, res.status, res.statusText, Date.now() - started, { nonJson: text.slice(0, 200) });
    throw new Error(`Server error (${res.status}). Please try again.`);
  }
  logger.network.response(id, res.status, res.statusText, Date.now() - started, data);
  if (!res.ok || data.success === false) throw new Error(data.message || `Request failed (${res.status}).`);
  return data as T;
}
