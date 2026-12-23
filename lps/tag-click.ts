// A click on a tag in the sidebar: the Inbox, `tag:{tag}` in the search box and its search, in place of the vendor's tag view.
// The sidebar then highlights the tag from the search in force (`onlyTag`), and a second click on it comes here with null.
import type { IJMAPClient } from '@/lib/jmap/client-interface';
import { isFilterEmpty } from '@/lib/jmap/search-utils';
import { isAllFoldersSearchScope } from '@/lib/search-scope-folders';
import { useAuthStore } from '@/stores/auth-store';
import { useEmailStore } from '@/stores/email-store';
import { onlyTag, tagWord } from './tag-search';
import { AFTER_SUBMIT_MS, leaveNarrowView, openInbox } from './tag-search-box';

type OpenTagView = (keywordId: string | null, accountId?: string | null) => unknown;

// The search that waits for the page to open the Inbox; a later click replaces it.
let waiting: ReturnType<typeof setTimeout> | undefined;

// The store's search, not the page's: the page's writes each search to the recent searches, and a click is none the user typed.
function search(query: string): void {
  const { client } = useAuthStore.getState();
  if (!client) return;

  const mail = useEmailStore.getState();
  // An open message shows in place of the list in the layout with one column.
  if (mail.selectedEmail) mail.selectEmail(null);

  mail.clearSearchFilters();
  // Every folder except Spam and Trash, as the tag view, whatever the user's default scope is.
  mail.setSearchMailboxId('');
  void mail.searchEmails(client, query).catch(() => {});
}

function inboxIsOpen(): boolean {
  const { mailboxes, selectedMailbox, isUnifiedView, isScheduledView } = useEmailStore.getState();

  return !isUnifiedView && !isScheduledView && mailboxes.some((mb) => mb.role === 'inbox' && mb.id === selectedMailbox);
}

function leftInbox(): boolean {
  const { selectedKeyword, crossView } = useEmailStore.getState();

  return !!selectedKeyword || !!crossView;
}

/**
 * The sidebar's click on a tag, or null for a second click on the highlighted tag (the search ends, the Inbox shows).
 * A tag of a group account and a page without a session keep the vendor's tag view (`openTagView`).
 */
export async function tagClick(
  keywordId: string | null,
  accountId: string | null | undefined,
  openTagView: OpenTagView,
  showListOnPhone: () => void = () => {}
): Promise<void> {
  const { selectedKeyword } = useEmailStore.getState();
  clearTimeout(waiting);
  // A tag view that is open closes as the vendor closes it.
  if (accountId || !useAuthStore.getState().client || (keywordId === null && selectedKeyword)) { await openTagView(keywordId, accountId); return; }

  // On a phone the sidebar is a drawer over the list: it closes, as after the vendor's tag view.
  showListOnPhone();
  if (keywordId === null) {
    // Ended here, from the store: the page's go-to may still hold the state of before the search, and would then keep it.
    const mail = useEmailStore.getState();
    mail.setSearchQuery('');
    mail.clearSearchFilters();
    openInbox();

    return;
  }

  const query = tagWord(keywordId);
  // The page opens the Inbox and loads it; the search is started after that, or the Inbox's list would replace its result.
  const left = leaveNarrowView() || (!inboxIsOpen() && openInbox());
  // Not when the user went on to another folder or view meanwhile.
  if (left) waiting = setTimeout(() => { if (inboxIsOpen() && !leftInbox()) search(query); }, AFTER_SUBMIT_MS);
  else search(query);
}

/**
 * The tag that the sidebar highlights: the open tag view's, else the tag of a search that is one `tag:` word
 * over every folder with no filter and outside a view such as "All starred", which lists what the tag view listed.
 */
export function sidebarTag(selectedKeyword: string | null, searchQuery: string): string | null {
  if (selectedKeyword) return selectedKeyword;

  const { searchFilters, searchMailboxId, crossView, isUnifiedView } = useEmailStore.getState();
  const whole = isFilterEmpty(searchFilters) && isAllFoldersSearchScope(searchMailboxId) && !crossView && !isUnifiedView;

  return whole ? onlyTag(searchQuery) : null;
}

/**
 * The list after a message was dropped on a tag row. The vendor loaded the open folder, which replaced the result of a search in force
 * and left its text in the box; a search is run again in its place.
 */
export async function reloadAfterTagDrop(client: IJMAPClient, loadFolder: (client: IJMAPClient, mailboxId?: string) => Promise<void>): Promise<void> {
  const mail = useEmailStore.getState();

  if (mail.searchQuery.trim() || !isFilterEmpty(mail.searchFilters)) await mail.refreshCurrentMailbox(client);
  else await loadFolder(client, mail.selectedMailbox);
}
