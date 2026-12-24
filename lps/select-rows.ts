// `*` then a letter, as Gmail's "threadlist selection": ticks the rows of the mail list by a rule. A row is what the list
// shows as one line, a conversation with all its messages or one message. Only the rows loaded so far, as the app's
// Cmd+A; the app's own banner then offers the rest of the folder.
import type { Email } from '@/lib/jmap/types';
import { emailKeyFor } from '@/lib/thread-utils';
import { useEmailStore } from '@/stores/email-store';

export const ROW_RULES = ['all', 'none', 'read', 'unread', 'starred', 'unstarred'] as const;
export type RowRule = (typeof ROW_RULES)[number];

// The vendor's id of the list (hooks/use-keyboard-shortcuts.ts, `#message-list`).
const LIST = 'message-list';

function listShown(): boolean {
  const list = document.getElementById(LIST);

  // With a message open the layout "mountain view" keeps the list in the page, invisible and inert.
  return !!list && list.getClientRects().length > 0 && !list.closest('[inert]') && getComputedStyle(list).visibility !== 'hidden';
}

/**
 * `lps.selectRows`: ticks the rows that the rule names and unticks every other row. False while no list is displayed.
 * A conversation is unread while one of its messages is unread, and starred while one is starred, as its row shows it.
 */
export function selectRows(rule: RowRule): boolean {
  if (!listShown()) return false;

  const store = useEmailStore.getState();

  if (rule === 'all') store.selectAllEmails();
  if (rule === 'none') store.clearSelection();
  if (rule === 'all' || rule === 'none') return true;

  const emails = store.listRowsEmails ?? store.emails;
  const byKey = new Map(emails.map((email) => [emailKeyFor(email), email]));
  // An empty list of rows is a list with every section folded: nothing to tick.
  const rows = store.listRows ? store.listRows : emails.map((email) => ({ key: emailKeyFor(email), members: [emailKeyFor(email)] }));
  // One answer for each message of the row that is loaded.
  const has = (members: string[], keyword: '$seen' | '$flagged') => members.flatMap((key) => {
    const email = byKey.get(key);

    return email ? [email.keywords?.[keyword] === true] : [];
  });
  const matches: Record<Exclude<RowRule, 'all' | 'none'>, (members: string[]) => boolean> = {
    // A row none of whose messages is loaded has no known state and matches no rule.
    read: (members) => has(members, '$seen').length > 0 && has(members, '$seen').every(Boolean),
    unread: (members) => has(members, '$seen').some((seen) => !seen),
    starred: (members) => has(members, '$flagged').some(Boolean),
    unstarred: (members) => has(members, '$flagged').length > 0 && !has(members, '$flagged').some(Boolean),
  };

  useEmailStore.setState({ selectedEmailKeys: new Set(rows.filter((row) => matches[rule](row.members)).flatMap((row) => row.members)) });

  return true;
}

/**
 * `x` on the cursor row: ticks every message of the row of `email`, or unticks them when all are ticked, as a click on
 * the row's box. The vendor ticked the one message under the cursor, so an action on the ticks took one message of a
 * conversation and not its row.
 */
export function toggleRow(email: Email): void {
  const store = useEmailStore.getState();
  const key = emailKeyFor(email);
  const members = store.listRows?.find((row) => row.key === key || row.members.includes(key))?.members ?? [key];
  const ticks = new Set(store.selectedEmailKeys);
  const all = members.every((member) => ticks.has(member));

  for (const member of members) if (all) ticks.delete(member); else ticks.add(member);

  useEmailStore.setState({ selectedEmailKeys: ticks, lastSelectedEmailKey: key });
}

/** The rule of a call, or an error that names the method. */
export function rowRule(method: string, value: unknown): RowRule {
  if (!ROW_RULES.includes(value as RowRule)) throw new Error(`${method}: the rule must be one of ${ROW_RULES.join(', ')}`);

  return value as RowRule;
}
