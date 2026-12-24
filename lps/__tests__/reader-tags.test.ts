import { describe, expect, it, vi } from 'vitest';
import type { Email } from '@/lib/jmap/types';
import { readerSetTag, readerTagIds, rowTagKey } from '@/lps/reader-tags';

const mail = (id: string, ...tags: string[]) => ({ id, threadId: 't', keywords: Object.fromEntries(tags.map((tag) => [`$label:${tag}`, true])) }) as unknown as Email;
// The open message a3 has no tag; the older a1 has blue.
const A = [mail('a1', 'blue'), mail('a2'), mail('a3', 'red')];
const OPEN = A[2];

describe('readerTagIds', () => {
  it('a conversation has the tags of every message of its row', () => {
    expect(readerTagIds(OPEN, rowTagKey(OPEN, A)).sort()).toEqual(['blue', 'red']);
    expect(rowTagKey(OPEN, A)).toBe(rowTagKey(OPEN, [...A]));
  });

  it('one message, a row of one, or a row without the open message has the tags of the open message', () => {
    expect(readerTagIds(OPEN)).toEqual(['red']);
    expect(readerTagIds(OPEN, rowTagKey(OPEN, [OPEN]))).toEqual(['red']);
    expect(readerTagIds(OPEN, rowTagKey(OPEN, [A[0], A[1]]))).toEqual(['red']);
    expect(readerTagIds(null, rowTagKey(null, A))).toEqual([]);
  });
});

describe('readerSetTag', () => {
  it('a change on the open message of a conversation goes to the row', () => {
    const setOne = vi.fn();
    const setRow = vi.fn();

    readerSetTag(OPEN, A, setOne, setRow)('a3', 'blue');
    expect(setRow).toHaveBeenCalledWith('a3', 'blue', 'a3', A);
    expect(setOne).not.toHaveBeenCalled();
  });

  it('a change on one message, or on another message than the open one, goes to that message', () => {
    const setOne = vi.fn();
    const setRow = vi.fn();

    readerSetTag(OPEN, [OPEN], setOne, setRow)('a3', 'blue');
    readerSetTag(OPEN, A, setOne, setRow)('a1', null);
    expect(setOne.mock.calls).toEqual([['a3', 'blue'], ['a1', null]]);
    expect(setRow).not.toHaveBeenCalled();
  });
});
