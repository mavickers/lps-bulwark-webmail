// Plugin-frame half of lps/plugin-api.ts. Imports no stores: it runs in every plugin frame.

type CallApi = (method: string, args: unknown[], timeoutMs?: number) => Promise<unknown>;

/** The plugin's `api.lps`. */
export function lpsRuntime(callApi: CallApi) {
  return {
    /** Refreshes the mail list as the Refresh button does (email:read). */
    refreshMail: () => callApi('lps.refreshMail', []) as Promise<void>,
  };
}
