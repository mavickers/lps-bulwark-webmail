import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstalledPlugin } from '@/lib/plugin-types';
import { useAuthStore } from '@/stores/auth-store';
import { useEmailStore } from '@/stores/email-store';

const refreshMailView = vi.fn(async () => undefined);
vi.mock('@/lib/manual-mail-refresh', () => ({ refreshMailView: (...a: unknown[]) => refreshMailView(...(a as [])) }));

import { LPS_PERMS, dispatchLps, registerMailRefresh } from '@/lps/plugin-api';
import { dispatchApiCall, PERM_PER_METHOD } from '@/lib/plugin-sandbox/host-api';

function plugin(perms: string[]): InstalledPlugin {
  return {
    id: 'lps-mail-keys', name: 'Mail keys', version: '1.0.0', author: 'lps', description: '',
    type: 'hook', permissions: perms, grantedPermissions: perms, entrypoint: 'index.js',
    enabled: true, status: 'running', settings: {},
  };
}

const fakeClient = { id: 'client' };

// Page refreshes registered by a test; released after it, also when an assertion fails.
const registered: Array<() => void> = [];
function register(refresh: () => Promise<void>): () => void {
  const unregister = registerMailRefresh(refresh);
  registered.push(unregister);

  return unregister;
}

afterEach(() => {
  registered.splice(0).forEach((unregister) => unregister());
});

beforeEach(() => {
  refreshMailView.mockClear();
  useAuthStore.setState({ client: fakeClient as never });
  useEmailStore.setState({ error: null });
});

describe('lps plugin api, host half', () => {
  it('maps lps.refreshMail to email:read, and PERM_PER_METHOD has it', () => {
    expect(LPS_PERMS).toEqual({ 'lps.refreshMail': 'email:read' });
    expect(PERM_PER_METHOD['lps.refreshMail']).toBe('email:read');
  });

  it('refreshes the mail view with the session client and returns nothing', async () => {
    await expect(dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', [])).resolves.toBeUndefined();
    expect(refreshMailView).toHaveBeenCalledWith(fakeClient);
  });

  it('rejects when the store records a new error during the refresh', async () => {
    refreshMailView.mockImplementationOnce(async () => { useEmailStore.setState({ error: 'Network down' }); });

    await expect(dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', [])).rejects.toThrow('Network down');
  });

  it('resolves when an error from before stays unchanged', async () => {
    useEmailStore.setState({ error: 'Old failure' });

    await expect(dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', [])).resolves.toBeUndefined();
  });

  it('rejects when the refresh replaces a stale error with a different one', async () => {
    useEmailStore.setState({ error: 'Old failure' });
    refreshMailView.mockImplementationOnce(async () => { useEmailStore.setState({ error: 'Network down' }); });

    await expect(dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', [])).rejects.toThrow('Network down');
  });

  it('uses the refresh the Mail page registered, until it unregisters', async () => {
    const page = vi.fn(async () => undefined);
    const unregister = register(page);

    await dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', []);
    expect(page).toHaveBeenCalledTimes(1);
    expect(refreshMailView).not.toHaveBeenCalled();

    unregister();
    await dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', []);
    expect(page).toHaveBeenCalledTimes(1);
    expect(refreshMailView).toHaveBeenCalledTimes(1);
  });

  it('keeps a newer page refresh when an older one unregisters', async () => {
    const older = vi.fn(async () => undefined);
    const newer = vi.fn(async () => undefined);
    const unregisterOlder = register(older);
    register(newer);

    unregisterOlder();
    await dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', []);
    expect(newer).toHaveBeenCalledTimes(1);
    expect(older).not.toHaveBeenCalled();
  });

  it('rejects when the page refresh records a new error', async () => {
    register(async () => { useEmailStore.setState({ error: 'Network down' }); });

    await expect(dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', [])).rejects.toThrow('Network down');
  });

  it('rejects when there is no session', async () => {
    useAuthStore.setState({ client: null });

    await expect(dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', [])).rejects.toThrow('lps.refreshMail: no active session');
    expect(refreshMailView).not.toHaveBeenCalled();
  });

  it('refuses a plugin without email:read', async () => {
    await expect(dispatchApiCall(plugin(['ui:keyboard']), 'lps.refreshMail', [])).rejects.toThrow('lacks permission "email:read"');
    expect(refreshMailView).not.toHaveBeenCalled();
  });

  it('answers an unknown lps method as the vendor does', async () => {
    await expect(dispatchApiCall(plugin(['email:read']), 'lps.nothing', [])).rejects.toThrow('Unknown API method "lps.nothing"');
    await expect(dispatchLps('lps.nothing', [])).rejects.toThrow('Unknown API method "lps.nothing"');
  });
});
