import type { Permission } from '@/lib/plugin-types';
import { refreshMailView } from '@/lib/manual-mail-refresh';
import { sessionClient } from '@/lib/plugin-sandbox/host-api-input';
import { useEmailStore } from '@/stores/email-store';

// The Mail page's own refresh while the page is mounted; it shows the toolbar's busy state.
let pageRefresh: (() => Promise<void>) | null = null;

/** Method → permission of the plugin API group `lps`, joined into PERM_PER_METHOD. */
export const LPS_PERMS: Readonly<Record<string, Permission | null>> = {
  'lps.refreshMail': 'email:read',
};

/** Runs a method of the group; the host has checked the permission before. */
export async function dispatchLps(method: string, _args: unknown[]): Promise<unknown> {
  switch (method) {
    case 'lps.refreshMail':
      return refreshMail(method);
    default:
      throw new Error(`Unknown API method "${method}"`);
  }
}

// The store keeps its failures in `error` and does not clear it on success; only a changed value is new.
async function refreshMail(method: string): Promise<void> {
  const client = sessionClient(method);
  const before = useEmailStore.getState().error;
  await (pageRefresh ? pageRefresh() : refreshMailView(client));
  const after = useEmailStore.getState().error;
  if (after && after !== before) throw new Error(after);
}

/** The Mail page hands over its refresh; returns the function that takes it back. */
export function registerMailRefresh(refresh: () => Promise<void>): () => void {
  pageRefresh = refresh;

  return () => {
    if (pageRefresh === refresh) pageRefresh = null;
  };
}
