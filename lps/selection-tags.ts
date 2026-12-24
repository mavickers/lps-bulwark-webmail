// The tags that the tag menu of the ticked rows shows as checked or as partial. It counts rows, not messages: a
// conversation with all its listed messages ticked is one row and has every tag of its messages, as its row in the
// list shows them. Counting messages made a tag on one message of a conversation partial, so a click added the tag
// to the other messages and the row could never lose it.
import type { Email } from '@/lib/jmap/types';
import { emailKeyFor, getThreadTagIds, threadKeyFor } from '@/lib/thread-utils';

export interface SelectionTags {
  /** On every ticked row: a click takes the tag off. */
  applied: string[];
  /** On some of the ticked rows: a click puts the tag on the others. */
  partial: string[];
}

/**
 * `selected`: the ticked messages. `listed`: the messages of the list, which make the rows as the vendor's
 * rowSelection makes them. `conversations`: false while the list shows one message per row.
 */
export function selectionTags(selected: readonly Email[], listed: readonly Email[], conversations: boolean): SelectionTags {
  if (selected.length === 0) return { applied: [], partial: [] };

  const ticked = new Set(selected.map(emailKeyFor));
  const byThread = new Map<string, Email[]>();

  if (conversations) for (const email of listed) byThread.set(threadKeyFor(email), [...(byThread.get(threadKeyFor(email)) ?? []), email]);

  const rows: Email[][] = [];
  const inRow = new Set<string>();

  for (const members of byThread.values()) {
    if (members.length < 2 || !members.every((email) => ticked.has(emailKeyFor(email)))) continue;

    rows.push(members);
    for (const email of members) inRow.add(emailKeyFor(email));
  }

  for (const email of selected) if (!inRow.has(emailKeyFor(email))) rows.push([email]);

  const counts = new Map<string, number>();

  for (const row of rows) for (const tagId of getThreadTagIds(row)) counts.set(tagId, (counts.get(tagId) ?? 0) + 1);

  const applied: string[] = [];
  const partial: string[] = [];

  for (const [tagId, count] of counts) (count === rows.length ? applied : partial).push(tagId);

  return { applied, partial };
}
