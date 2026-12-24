// Plugin-frame half of lps/plugin-api.ts. Imports no stores: it runs in every plugin frame.

type CallApi = (method: string, args: unknown[], timeoutMs?: number) => Promise<unknown>;
type Direction = 'next' | 'previous';
type RowRule = 'all' | 'none' | 'read' | 'unread' | 'starred' | 'unstarred';

/** The plugin's `api.lps`. */
export function lpsRuntime(callApi: CallApi) {
  return {
    /** With a message open, goes back to the list as Escape does; resolves false when no message is shown (email:read). */
    closeMessage: () => callApi('lps.closeMessage', []) as Promise<boolean>,
    /** Lists every message of all folders except Spam and Trash, as a search under the chip "All mail"; resolves false without a session (email:read). */
    goToAllMail: () => callApi('lps.goToAllMail', []) as Promise<boolean>,
    /** Opens an empty composer in a window of its own; resolves false when no window opened, as under a pop-up blocker (ui:keyboard). */
    openComposeWindow: () => callApi('lps.openComposeWindow', []) as Promise<boolean>,
    /** Opens the tag menu as a click on the tag button does: of the reader toolbar with a message open, else of the list toolbar with rows ticked; resolves false when the button is not there (email:read). */
    openTagMenu: () => callApi('lps.openTagMenu', []) as Promise<boolean>,
    /** Refreshes the mail list as the Refresh button does (email:read). */
    refreshMail: () => callApi('lps.refreshMail', []) as Promise<void>,
    /** Ticks the rows of the mail list that the rule names and unticks the others; only the rows loaded so far. Resolves false while no list is displayed (email:read). */
    selectRows: (rule: RowRule) => callApi('lps.selectRows', [rule]) as Promise<boolean>,
    /** Limits one of the plugin's keys to a state ('message-open', 'rows-selected') or to a list of states; call it from `activate` and return the promise (ui:keyboard). */
    setKeyCondition: (keyId: string, state: string | string[]) => callApi('lps.setKeyCondition', [keyId, state]) as Promise<void>,
    /** Puts the focus in the search box, empties it and leaves `tag:`; from a tag view it goes to the Inbox first. Resolves false when no search box is shown (ui:keyboard). */
    startTagSearch: () => callApi('lps.startTagSearch', []) as Promise<boolean>,
    /** Moves the keyboard focus to the next or previous message of the open conversation (email:read). */
    stepConversation: (direction: Direction) => callApi('lps.stepConversation', [direction]) as Promise<void>,
    /** With a message open, opens the next or previous row of the mail list (email:read). */
    stepMailList: (direction: Direction) => callApi('lps.stepMailList', [direction]) as Promise<void>,
  };
}
