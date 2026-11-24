/**
 * accountApi.ts — client for server-side account deletion.
 * Uses the shared authenticated fetch (Clerk Bearer injected by _layout).
 * No email/userId is sent: the server derives identity from the session.
 */
import { getApiBase } from './apiBase';
import { authenticatedFetch } from './authenticatedFetch';

export interface DeleteAccountResult {
  success: boolean;
  error?: string;
}

const DELETE_TIMEOUT_MS = 25_000;

export async function deleteAccountOnServer(): Promise<DeleteAccountResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), DELETE_TIMEOUT_MS);
  try {
    const res = await authenticatedFetch(`${getApiBase()}/api/account`, {
      method: 'DELETE',
      signal: ctrl.signal,
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return { success: false, error: String(json.error ?? `HTTP ${res.status}`) };
    }
    return { success: true };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : 'Network error' };
  } finally {
    clearTimeout(timer);
  }
}