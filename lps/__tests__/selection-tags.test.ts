import { describe, expect, it } from 'vitest';
import type { Email } from '@/lib/jmap/types';
import { selectionTags } from '@/lps/selection-tags';

const mail = (id: string, threadId: string, ...tags: string[]) => ({ id, threadId, keywords: Object.fromEntries(tags.map((tag) => [`$label:${tag}`, true])) }) as unknown as Email;
// Conversation a has blue on one of its three messages; b and c are single messages.
const A = [mail('a1', 'a'), mail('a2', 'a', 'blue'), mail('a3', 'a')];
const B = mail('b1', 'b', 'blue', 'red');
const C = mail('c1', 'c');
const LISTED = [...A, B, C];

describe('selectionTags', () => {
  it('a tag on one message of a fully ticked conversation is applied, so a click takes it off', () => {
    expect(selectionTags(A, LISTED, true)).toEqual({ applied: ['blue'], partial: [] });
  });

  it('counts rows: a tag on every ticked row is applied, a tag on some is partial', () => {
    expect(selectionTags([...A, B], LISTED, true)).toEqual({ applied: ['blue'], partial: ['red'] });
    expect(selectionTags([...A, B, C], LISTED, true)).toEqual({ applied: [], partial: ['blue', 'red'] });
  });

  it('messages of a conversation that is not ticked whole are rows of their own', () => {
    expect(selectionTags([A[0], A[1]], LISTED, true)).toEqual({ applied: [], partial: ['blue'] });
  });

  it('counts messages while the list shows one message per row', () => {
    expect(selectionTags(A, LISTED, false)).toEqual({ applied: [], partial: ['blue'] });
  });

  it('nothing ticked has no tags', () => {
    expect(selectionTags([], LISTED, true)).toEqual({ applied: [], partial: [] });
  });
});
