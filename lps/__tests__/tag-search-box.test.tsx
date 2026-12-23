// With the vendor's real search box: the text of the box is React state, and these tests fail when the box stops following an `input` event.
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SearchBox } from '@/components/search/search-box';
import { useAuthStore } from '@/stores/auth-store';
import { useEmailStore } from '@/stores/email-store';
import { useSearchHistoryStore } from '@/stores/search-history-store';
import { goToAllMail, registerMailGoTo, startTagSearch } from '@/lps/tag-search-box';

vi.mock('@/components/ui/avatar', () => ({ Avatar: () => null }));
vi.mock('@/stores/contact-store', () => {
  const state = { contacts: [], recentRecipients: [], directoryPrincipals: [], getAutocomplete: () => [] };
  const hook = (sel?: (s: typeof state) => unknown) => (typeof sel === 'function' ? sel(state) : state);
  hook.getState = () => state;
  hook.setState = (p: Partial<typeof state>) => Object.assign(state, p);

  return { useContactStore: hook };
});

const onChange = vi.fn();
const onSubmit = vi.fn();
const onClear = vi.fn();
const goTo = vi.fn();
const advancedSearch = vi.fn(async () => undefined);
const client = { id: 'client' };
// What the list shows when the search runs: the text, the scope and the filter of the store at that moment.
const allMail = () => advancedSearch.mock.calls.map(() => { const s = useEmailStore.getState(); return [s.searchQuery, s.searchMailboxId, s.searchFilters.pluginFilter]; });
const ALL = ['', '', { pluginId: 'lps', label: 'All mail', filter: { minSize: 0 } }];
let takeBack: () => void;
// A page whose search does not end when the emptied box loses the focus.
let keepsSearch = false;

// As the Mail page: the box shows the store's search, and a change of the box goes to the store.
function Box() {
  const value = useEmailStore((s) => s.searchQuery);

  return (
    <SearchBox
      value={value}
      onChange={(v) => { onChange(v); if (v || !keepsSearch) useEmailStore.setState({ searchQuery: v }); }}
      onSubmit={onSubmit}
      onClear={() => { onClear(); useEmailStore.setState({ searchQuery: '' }); }}
      onSelectContact={() => {}}
    />
  );
}

const field = () => screen.getByRole('combobox') as HTMLInputElement;
const type = (text: string) => fireEvent.change(field(), { target: { value: text } });
const enter = () => {
  // As a browser: the key first, then the form's submit when no handler refused the key.
  if (fireEvent.keyDown(field(), { key: 'Enter' })) fireEvent.submit(field().closest('form')!);
};

beforeEach(() => {
  vi.useFakeTimers();
  onChange.mockClear();
  onSubmit.mockClear();
  onClear.mockClear();
  goTo.mockClear();
  advancedSearch.mockClear();
  useAuthStore.setState({ client: client as never });
  useSearchHistoryStore.setState({ recentSearches: [] });
  goTo.mockReset();
  useEmailStore.setState({ searchQuery: '', selectedKeyword: null, crossView: null as never, searchMailboxId: 'folder-1', advancedSearch: advancedSearch as never });
  useEmailStore.getState().clearSearchFilters();
  takeBack = registerMailGoTo(goTo);
  render(<Box />);
});
afterEach(() => {
  keepsSearch = false;
  takeBack();
  vi.useRealTimers();
});

describe('g then t', () => {
  it('puts the focus in the box, empties it and leaves tag: with the caret at the end', () => {
    type('old words');

    let started = false;
    act(() => { started = startTagSearch(); });

    expect(started).toBe(true);
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe('tag:');
    expect(field().selectionStart).toBe(4);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(goTo).not.toHaveBeenCalled();

    // The box follows: what is typed next is added to the text it holds.
    type('tag:work');
    enter();
    expect(onSubmit).toHaveBeenCalledWith('tag:work');
  });

  it('goes to the Inbox first when a tag view is open', () => {
    act(() => { useEmailStore.setState({ selectedKeyword: 'work', searchQuery: 'invoice' }); });
    // As the page: opening the Inbox from its own tag view ends the search in force.
    goTo.mockImplementation(() => useEmailStore.setState({ selectedKeyword: null, searchQuery: '' }));

    act(() => { startTagSearch(); });
    expect(goTo.mock.calls).toEqual([['inbox']]);
    expect(document.activeElement).toBe(field());

    act(() => { vi.advanceTimersByTime(50); });
    expect(field().value).toBe('tag:');
    expect(field().selectionStart).toBe(4);
  });

  it('goes to the Inbox first from a view such as All starred', () => {
    useEmailStore.setState({ crossView: 'starred' as never });

    act(() => { startTagSearch(); });
    act(() => { vi.advanceTimersByTime(50); });

    expect(goTo.mock.calls).toEqual([['inbox']]);
    expect(field().value).toBe('tag:');
  });

  it('answers false when no search box is shown', () => {
    field().disabled = true;

    expect(startTagSearch()).toBe(false);
  });
});

describe('g then a', () => {
  it('lists every message at once, in place of a search in force', () => {
    act(() => { useEmailStore.setState({ searchQuery: 'invoice' }); });

    let listed = false;
    act(() => { listed = goToAllMail(); });

    expect(listed).toBe(true);
    expect(allMail()).toEqual([ALL]);
    expect(goTo).not.toHaveBeenCalled();
  });

  it('goes to the Inbox first from a tag view, and lists after the page has opened it', () => {
    useEmailStore.setState({ selectedKeyword: 'work' });

    act(() => { goToAllMail(); });
    expect(goTo.mock.calls).toEqual([['inbox']]);
    expect(advancedSearch).not.toHaveBeenCalled();

    act(() => { vi.advanceTimersByTime(50); });
    expect(allMail()).toEqual([ALL]);
  });

  it('answers false without a session', () => {
    useAuthStore.setState({ client: null });

    expect(goToAllMail()).toBe(false);
    expect(advancedSearch).not.toHaveBeenCalled();
  });
});

describe('a tag word left without Enter', () => {
  it('stays in the box when the box loses the focus, and the store never holds it', () => {
    type('tag:work');
    fireEvent.blur(field());

    expect(field().value).toBe('tag:work');
    expect(onChange).not.toHaveBeenCalled();
    expect(useEmailStore.getState().searchQuery).toBe('');
  });

  it('stays beside other words, and over a search in force', () => {
    act(() => { useEmailStore.setState({ searchQuery: 'invoice' }); });
    type('invoice tag:wo');
    fireEvent.blur(field());

    expect(field().value).toBe('invoice tag:wo');
    expect(onChange).not.toHaveBeenCalled();
    expect(useEmailStore.getState().searchQuery).toBe('invoice');
  });

  it('is the search after a later Enter', () => {
    type('tag:work');
    fireEvent.blur(field());
    enter();

    expect(onSubmit).toHaveBeenCalledWith('tag:work');
  });
});

describe('tag: with nothing after it', () => {
  it('is removed when the box loses the focus, and the store never holds it', () => {
    act(() => { startTagSearch(); });
    fireEvent.blur(field());

    expect(field().value).toBe('');
    expect(onChange).not.toHaveBeenCalled();
    expect(useEmailStore.getState().searchQuery).toBe('');
  });

  it('gives the box the search in force back when it loses the focus', () => {
    act(() => { useEmailStore.setState({ searchQuery: 'invoice' }); });
    act(() => { startTagSearch(); });
    fireEvent.blur(field());

    expect(field().value).toBe('invoice');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Enter empties the box and lists every message, outside Spam and Trash', () => {
    act(() => { startTagSearch(); });
    enter();

    expect(field().value).toBe('');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(advancedSearch).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field());

    vi.advanceTimersByTime(50);
    expect(document.activeElement).not.toBe(field());
    expect(onChange).not.toHaveBeenCalled();
    expect(advancedSearch).toHaveBeenCalledWith(client);
    expect(allMail()).toEqual([ALL]);
    expect(goTo).not.toHaveBeenCalled();
  });

  it('Enter ends a search in force before every message shows', () => {
    act(() => { useEmailStore.setState({ searchQuery: 'invoice' }); });
    act(() => { startTagSearch(); });
    enter();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(advancedSearch).not.toHaveBeenCalled();

    vi.advanceTimersByTime(50);
    expect(allMail()).toEqual([ALL]);
  });

  it('Enter waits for a search that ends late, and opens nothing when it does not end', () => {
    keepsSearch = true;
    act(() => { useEmailStore.setState({ searchQuery: 'invoice' }); });
    act(() => { startTagSearch(); });
    fireEvent.keyDown(field(), { key: 'Enter' });

    vi.advanceTimersByTime(500);
    expect(advancedSearch).not.toHaveBeenCalled();

    act(() => { useEmailStore.setState({ searchQuery: '' }); });
    vi.advanceTimersByTime(50);
    expect(allMail()).toEqual([ALL]);

    advancedSearch.mockClear();
    act(() => { useEmailStore.setState({ searchQuery: 'invoice' }); });
    act(() => { startTagSearch(); });
    fireEvent.keyDown(field(), { key: 'Enter' });
    vi.advanceTimersByTime(5000);
    act(() => { useEmailStore.setState({ searchQuery: '' }); });
    vi.advanceTimersByTime(5000);
    expect(advancedSearch).not.toHaveBeenCalled();
  });

  it('Enter on a highlighted row of the suggestion list is left to the list', () => {
    act(() => { startTagSearch(); });
    field().setAttribute('aria-activedescendant', 'row-1');
    fireEvent.keyDown(field(), { key: 'Enter' });
    vi.advanceTimersByTime(100);

    expect(field().value).toBe('tag:');
    expect(advancedSearch).not.toHaveBeenCalled();
  });

  it('stays when the focus moves into the suggestion list', () => {
    act(() => { startTagSearch(); });
    // The list of the box, which shows the tags after `tag:`; without a tag there is none, and one is made.
    const id = field().getAttribute('aria-controls')!;
    const list = document.getElementById(id) ?? Object.assign(document.createElement('div'), { id });
    const button = document.createElement('button');
    list.append(button);
    if (!list.isConnected) document.body.append(list);

    fireEvent.blur(field(), { relatedTarget: button });
    expect(field().value).toBe('tag:');

    button.remove();
  });

  it('Enter in a tag view opens the Inbox before every message is listed', () => {
    act(() => { useEmailStore.setState({ selectedKeyword: 'work' }); });
    type('tag:');
    enter();

    vi.advanceTimersByTime(50);
    expect(goTo.mock.calls).toEqual([['inbox']]);
    expect(advancedSearch).not.toHaveBeenCalled();

    vi.advanceTimersByTime(50);
    expect(allMail()).toEqual([ALL]);
  });

  it('is found with upper case and spaces around it too', () => {
    type('  TAG: ');
    fireEvent.blur(field());

    expect(field().value).toBe('');
  });

  it('leaves every other text alone, on a loss of focus and on Enter', () => {
    type('invoice');
    fireEvent.blur(field());
    expect(field().value).toBe('invoice');
    expect(onChange).toHaveBeenCalledWith('invoice');

    type('tag: work');
    enter();
    expect(onSubmit).toHaveBeenCalledWith('tag: work');
    vi.advanceTimersByTime(50);
    expect(advancedSearch).not.toHaveBeenCalled();
  });
});
