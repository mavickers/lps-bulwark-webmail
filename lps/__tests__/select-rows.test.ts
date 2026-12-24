import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Email } from '@/lib/jmap/types';
import { useEmailStore } from '@/stores/email-store';
import { rowRule, selectRows, toggleRow } from '@/lps/select-rows';

const mail = (id: string, keywords: Record<string, boolean> = {}) => ({ id, keywords }) as unknown as Email;
// Two conversations and two single messages: a2 is unread and c1 starred inside otherwise read, unstarred rows.
const EMAILS = [mail('a1', { $seen: true }), mail('a2'), mail('b1', { $seen: true }), mail('c1', { $seen: true, $flagged: true }), mail('c2', { $seen: true }), mail('d1')];
const ROWS = [{ key: 'a1', members: ['a1', 'a2'] }, { key: 'b1', members: ['b1'] }, { key: 'c1', members: ['c1', 'c2'] }, { key: 'd1', members: ['d1'] }];
const ticked = () => [...useEmailStore.getState().selectedEmailKeys].sort();

describe('lps.selectRows', () => {
  let shown = true;

  beforeEach(() => {
    shown = true;
    document.body.innerHTML = '<div id="message-list"></div>';
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(() => (shown ? [{}] : []) as unknown as DOMRectList);
    useEmailStore.setState({ emails: EMAILS, listRows: ROWS, listRowsEmails: EMAILS, selectedEmailKeys: new Set(['b1']) });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    useEmailStore.setState({ emails: [], listRows: null, listRowsEmails: null, selectedEmailKeys: new Set() });
  });

  it('ticks every loaded message for "all" and none for "none"', () => {
    expect(selectRows('all')).toBe(true);
    expect(ticked()).toEqual(['a1', 'a2', 'b1', 'c1', 'c2', 'd1']);
    expect(selectRows('none')).toBe(true);
    expect(ticked()).toEqual([]);
  });

  it.each([
    ['read', ['b1', 'c1', 'c2']],
    ['unread', ['a1', 'a2', 'd1']],
    ['starred', ['c1', 'c2']],
    ['unstarred', ['a1', 'a2', 'b1', 'd1']],
  ] as const)('"%s" ticks whole rows by the state the row shows, and unticks the others', (rule, keys) => {
    expect(selectRows(rule)).toBe(true);
    expect(ticked()).toEqual(keys);
  });

  it('takes each message as a row while the list has published no rows', () => {
    useEmailStore.setState({ listRows: null, listRowsEmails: null });

    expect(selectRows('unread')).toBe(true);
    expect(ticked()).toEqual(['a2', 'd1']);
  });

  it('changes nothing and answers false while no list is displayed', () => {
    shown = false;
    expect(selectRows('all')).toBe(false);
    document.body.innerHTML = '';
    shown = true;
    expect(selectRows('none')).toBe(false);

    // A message is open in the layout "mountain view": the list is in the page, invisible and inert.
    document.body.innerHTML = '<div inert><div id="message-list"></div></div>';
    expect(selectRows('all')).toBe(false);
    document.body.innerHTML = '<div style="visibility: hidden"><div id="message-list"></div></div>';
    expect(selectRows('all')).toBe(false);
    expect(ticked()).toEqual(['b1']);
  });

  it('ticks nothing for a list with every section folded, and passes over a row with no loaded message', () => {
    useEmailStore.setState({ listRows: [] });
    expect(selectRows('read')).toBe(true);
    expect(ticked()).toEqual([]);

    useEmailStore.setState({ listRows: [...ROWS, { key: 'x1', members: ['x1'] }] });
    selectRows('read');
    expect(ticked()).toEqual(['b1', 'c1', 'c2']);
    selectRows('unstarred');
    expect(ticked()).toEqual(['a1', 'a2', 'b1', 'd1']);
  });

  it('refuses a rule it does not know', () => {
    expect(rowRule('lps.selectRows', 'unread')).toBe('unread');
    expect(() => rowRule('lps.selectRows', 'spam')).toThrow('lps.selectRows: the rule must be one of all, none, read, unread, starred, unstarred');
  });
});

describe('toggleRow', () => {
  beforeEach(() => useEmailStore.setState({ emails: EMAILS, listRows: ROWS, listRowsEmails: EMAILS, selectedEmailKeys: new Set(['b1']) }));
  afterEach(() => useEmailStore.setState({ emails: [], listRows: null, listRowsEmails: null, selectedEmailKeys: new Set() }));

  it('ticks every message of a conversation row, then unticks them, and keeps the other ticks', () => {
    toggleRow(EMAILS[1]);
    expect(ticked()).toEqual(['a1', 'a2', 'b1']);
    toggleRow(EMAILS[0]);
    expect(ticked()).toEqual(['b1']);
  });

  it('completes a row that has some of its messages ticked', () => {
    useEmailStore.setState({ selectedEmailKeys: new Set(['c2']) });
    toggleRow(EMAILS[3]);
    expect(ticked()).toEqual(['c1', 'c2']);
  });

  it('toggles the one message while the list has no rows', () => {
    useEmailStore.setState({ listRows: null });
    toggleRow(EMAILS[5]);
    expect(ticked()).toEqual(['b1', 'd1']);
  });
});
