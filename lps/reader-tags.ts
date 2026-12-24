// The tags of the reader's header and tag menu. With a conversation open they are the tags of every message of its
// row in the list, as the row shows them, and a change goes to all those messages, as the row's own menu does it.
// The vendor reads and writes the open message only, so a tag on an older message showed on the row and not here.
import type { Email } from '@/lib/jmap/types';
import { emailKeyFor, getEmailTagIds, getThreadTagIds } from '@/lib/thread-utils';

type SetTag = (emailId: string, tagId: string | null, emailKey?: string, conversation?: Email[]) => unknown;

// `rowEmails`: the messages of the open message's row in the list; one message while the list has no conversations.
function isConversation(email: Email | null | undefined, rowEmails: readonly Email[] | undefined): rowEmails is Email[] {
  return !!email && !!rowEmails && rowEmails.length > 1 && rowEmails.some((member) => emailKeyFor(member) === emailKeyFor(email));
}

/**
 * The tags of the open conversation's row as one string, undefined without a conversation. A string, because the
 * viewer draws again for every prop of a new identity, and the row's messages are a new array at each list update.
 */
export function rowTagKey(email: Email | null | undefined, rowEmails: readonly Email[] | undefined): string | undefined {
  return isConversation(email, rowEmails) ? JSON.stringify(getThreadTagIds(rowEmails)) : undefined;
}

/** `key`: what rowTagKey gave. */
export function readerTagIds(email: Email | null | undefined, key?: string): string[] {
  return key ? (JSON.parse(key) as string[]) : getEmailTagIds(email?.keywords);
}

/** The reader's `onSetTag`. `setOne` changes one message; `setRow` changes a row (the vendor's setTagRow, which leaves drafts out). */
export function readerSetTag(email: Email | null | undefined, rowEmails: readonly Email[] | undefined, setOne: SetTag, setRow: SetTag) {
  return (emailId: string, tagId: string | null): void => {
    if (email && emailId === email.id && isConversation(email, rowEmails)) void setRow(emailId, tagId, emailKeyFor(email), rowEmails);
    else void setOne(emailId, tagId);
  };
}
