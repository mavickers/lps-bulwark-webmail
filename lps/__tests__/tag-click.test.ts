import { readFileSync } from 'fs';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth-store';
import { useEmailStore } from '@/stores/email-store';
import { useSearchHistoryStore } from '@/stores/search-history-store';
import { reloadAfterTagDrop, sidebarTag, tagClick } from '@/lps/tag-click';
import { onlyTag, setTagSearchSource, tagWord } from '@/lps/tag-search';
import { registerMailGoTo } from '@/lps/tag-search-box';
import { searchTags } from '@/lps/tag-search-source';

const TAGS = [
  { id: 'blue', name: 'Blue' },
  { id: 'tag-9f3a', name: 'Bills 2026' },
  { id: 'work/clients', name: 'Work/Clients' },
  { id: 'a-b', name: 'a-b' },
  { id: 'tag-77aa', name: 'a b' },
  { id: 'tag-q', name: 'say "hi"' },
];
const client = { id: 'client' };
const goTo = vi.fn();
const openTagView = vi.fn(async () => undefined);
const searchEmails = vi.fn(async () => undefined);
const selectEmail = vi.fn();
// What the store held when the search ran: the scope and the filters.
let atSearch: unknown[] = [];
let takeBack: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  goTo.mockReset();
  // As the page: the Inbox is open after the call.
  goTo.mockImplementation(() => useEmailStore.setState({ selectedMailbox: 'in', selectedKeyword: null, crossView: null as never, isScheduledView: false }));
  openTagView.mockClear();
  searchEmails.mockReset();
  searchEmails.mockImplementation(async () => { const s = useEmailStore.getState(); atSearch = [s.searchMailboxId, s.searchFilters.pluginFilter, s.searchFilters.isStarred]; });
  selectEmail.mockClear();
  setTagSearchSource(() => TAGS);
  useAuthStore.setState({ client: client as never });
  useSearchHistoryStore.setState({ recentSearches: [] });
  useEmailStore.setState({
    mailboxes: [{ id: 'in', role: 'inbox' }, { id: 'sent', role: 'sent' }] as never, selectedMailbox: 'in', selectedKeyword: null, crossView: null as never,
    isUnifiedView: false, isScheduledView: false, selectedEmail: null, searchQuery: '', searchMailboxId: 'sent', searchEmails: searchEmails as never, selectEmail: selectEmail as never,
  });
  useEmailStore.getState().setSearchFilters({ isStarred: true });
  takeBack = registerMailGoTo(goTo);
});
afterEach(() => {
  takeBack();
  setTagSearchSource(searchTags);
  vi.useRealTimers();
});

describe('the tag: word of a tag', () => {
  it('is the name as it is typed', () => {
    expect(tagWord('blue')).toBe('tag:blue');
    expect(tagWord('tag-9f3a')).toBe('tag:bills-2026');
    expect(tagWord('work/clients')).toBe('tag:work/clients');
    expect(tagWord('tag-q')).toBe('tag:say-"hi"');
  });

  it('is the id when the name would find another tag too, or the tag is not known', () => {
    expect(tagWord('a-b')).toBe('tag:a-b');
    expect(tagWord('tag-77aa')).toBe('tag:tag-77aa');
    expect(tagWord('gone')).toBe('tag:gone');
  });

  it('names its tag alone, for every tag', () => {
    for (const tag of TAGS.filter((t) => t.id !== 'a-b')) expect(onlyTag(tagWord(tag.id))).toBe(tag.id);
  });
});

describe('the tag that a search text names alone', () => {
  it('is found for one tag: word, by name or id, in any case', () => {
    expect(onlyTag('tag:blue')).toBe('blue');
    expect(onlyTag(' TAG:Bills-2026 ')).toBe('tag-9f3a');
    expect(onlyTag('tag:tag-77aa')).toBe('tag-77aa');
  });

  it('is none with another word, a second tag, two tags typed alike, an unknown tag or no tag word', () => {
    expect(onlyTag('tag:blue invoice')).toBeNull();
    expect(onlyTag('tag:blue tag:work/clients')).toBeNull();
    expect(onlyTag('tag:a-b')).toBeNull();
    expect(onlyTag('tag:nothing')).toBeNull();
    expect(onlyTag('"tag:blue"')).toBeNull();
    expect(onlyTag('blue')).toBeNull();
    expect(onlyTag('')).toBeNull();
  });
});

describe('a click on a tag in the sidebar', () => {
  it('runs the search of the tag in the Inbox at once, over every folder and without the filters of before', async () => {
    await tagClick('tag-9f3a', null, openTagView);

    expect(searchEmails).toHaveBeenCalledWith(client, 'tag:bills-2026');
    expect(atSearch).toEqual(['', null, null]);
    expect(goTo).not.toHaveBeenCalled();
    expect(openTagView).not.toHaveBeenCalled();
  });

  it('writes nothing to the recent searches', async () => {
    await tagClick('blue', null, openTagView);

    expect(useSearchHistoryStore.getState().recentSearches).toEqual([]);
  });

  it('opens the Inbox first from another folder, and searches after the page has opened it', async () => {
    useEmailStore.setState({ selectedMailbox: 'sent' });
    await tagClick('blue', null, openTagView);

    expect(goTo).toHaveBeenCalledWith('inbox');
    expect(searchEmails).not.toHaveBeenCalled();
    vi.advanceTimersByTime(50);
    expect(searchEmails).toHaveBeenCalledWith(client, 'tag:blue');
  });

  it.each([
    ['a tag view', { selectedKeyword: 'old' }],
    ['a view such as All starred', { crossView: 'starred' }],
    ['the scheduled view', { isScheduledView: true }],
  ])('opens the Inbox first from %s', async (_name, state) => {
    useEmailStore.setState(state as never);
    await tagClick('blue', null, openTagView);

    expect(goTo).toHaveBeenCalledWith('inbox');
    vi.advanceTimersByTime(50);
    expect(searchEmails).toHaveBeenCalledTimes(1);
  });

  it('closes the drawer of a phone, and leaves that to the vendor for its own tag view', async () => {
    const showListOnPhone = vi.fn();
    await tagClick('blue', null, openTagView, showListOnPhone);
    await tagClick(null, null, openTagView, showListOnPhone);
    expect(showListOnPhone).toHaveBeenCalledTimes(2);

    await tagClick('blue', 'team', openTagView, showListOnPhone);
    expect(showListOnPhone).toHaveBeenCalledTimes(2);
  });

  it('closes an open message before the search', async () => {
    useEmailStore.setState({ selectedEmail: { id: 'm1' } as never });
    await tagClick('blue', null, openTagView);

    expect(selectEmail).toHaveBeenCalledWith(null);
  });

  it('a second click on the highlighted tag ends the search in the store, then opens the Inbox', async () => {
    useEmailStore.setState({ searchQuery: 'tag:blue' });
    let atGoTo: unknown[] = [];
    goTo.mockImplementation(() => { const m = useEmailStore.getState(); atGoTo = [m.searchQuery, m.searchFilters.isStarred]; });
    await tagClick(null, null, openTagView);

    expect(atGoTo).toEqual(['', null]);
    expect(goTo).toHaveBeenCalledWith('inbox');
    expect(searchEmails).not.toHaveBeenCalled();
    expect(openTagView).not.toHaveBeenCalled();
  });

  it.each([
    ['a tag of a group account', () => {}, ['blue', 'team']],
    ['a page without a session', () => useAuthStore.setState({ client: null as never }), ['blue', null]],
    ['the close of an open tag view', () => useEmailStore.setState({ selectedKeyword: 'blue' }), [null, null]],
  ])('leaves %s to the vendor\'s tag view', async (_name, prepare, [id, account]) => {
    prepare();
    await tagClick(id, account, openTagView);

    expect(openTagView).toHaveBeenCalledWith(id, account);
    expect(searchEmails).not.toHaveBeenCalled();
    expect(goTo).not.toHaveBeenCalled();
  });
});

describe('the tag that the sidebar highlights', () => {
  beforeEach(() => { useEmailStore.getState().clearSearchFilters(); useEmailStore.setState({ searchMailboxId: '' }); });

  it('is the open tag view\'s, else the tag of a search that is one tag: word', () => {
    expect(sidebarTag('old', 'tag:blue')).toBe('old');
    expect(sidebarTag(null, 'tag:blue')).toBe('blue');
    expect(sidebarTag(null, 'tag:blue invoice')).toBeNull();
    expect(sidebarTag(null, '')).toBeNull();
  });

  it('is none when a filter or one folder narrows the search', () => {
    useEmailStore.setState({ searchMailboxId: 'sent' });
    expect(sidebarTag(null, 'tag:blue')).toBeNull();

    useEmailStore.setState({ searchMailboxId: '' });
    useEmailStore.getState().setSearchFilters({ isStarred: true });
    expect(sidebarTag(null, 'tag:blue')).toBeNull();

    useEmailStore.getState().clearSearchFilters();
    useEmailStore.setState({ searchMailboxId: '', crossView: 'starred' as never });
    expect(sidebarTag(null, 'tag:blue')).toBeNull();

    useEmailStore.setState({ crossView: null as never, isUnifiedView: true });
    expect(sidebarTag(null, 'tag:blue')).toBeNull();
  });
});

describe('a click that waits for the Inbox', () => {
  it('runs one search, of the last tag clicked', async () => {
    useEmailStore.setState({ selectedMailbox: 'sent' });
    await tagClick('blue', null, openTagView);
    useEmailStore.setState({ selectedMailbox: 'sent' });
    await tagClick('tag-9f3a', null, openTagView);
    vi.advanceTimersByTime(50);

    expect(searchEmails.mock.calls).toEqual([[client, 'tag:bills-2026']]);
  });

  it('runs no search when the user went on to another folder meanwhile', async () => {
    useEmailStore.setState({ selectedMailbox: 'sent' });
    await tagClick('blue', null, openTagView);
    useEmailStore.setState({ selectedMailbox: 'sent' });
    vi.advanceTimersByTime(50);

    expect(searchEmails).not.toHaveBeenCalled();
  });
});

describe('the list after a drop on a tag row', () => {
  const fetchEmails = vi.fn(async () => undefined);
  const refreshCurrentMailbox = vi.fn(async () => undefined);

  beforeEach(() => {
    fetchEmails.mockClear();
    refreshCurrentMailbox.mockClear();
    useEmailStore.getState().clearSearchFilters();
    useEmailStore.setState({ refreshCurrentMailbox: refreshCurrentMailbox as never });
  });

  it('is the open folder when no search is in force, as the vendor loads it', async () => {
    await reloadAfterTagDrop(client as never, fetchEmails);

    expect(fetchEmails).toHaveBeenCalledWith(client, 'in');
    expect(refreshCurrentMailbox).not.toHaveBeenCalled();
  });

  it('is the search again when one is in force, by text or by filter', async () => {
    useEmailStore.setState({ searchQuery: 'tag:blue' });
    await reloadAfterTagDrop(client as never, fetchEmails);
    useEmailStore.setState({ searchQuery: '' });
    useEmailStore.getState().setSearchFilters({ isStarred: true });
    await reloadAfterTagDrop(client as never, fetchEmails);

    expect(refreshCurrentMailbox).toHaveBeenCalledTimes(2);
    expect(fetchEmails).not.toHaveBeenCalled();
  });
});

describe('the vendor lines of the tag click', () => {
  const read = (file: string) => readFileSync(path.resolve(__dirname, '../..', file), 'utf8');

  it('the page still calls our click, gives the sidebar our tag, and a folder click ends a search with a tag word', () => {
    const page = read('components/mail/mail-app.tsx');

    expect(page).toContain('onTagSelect: (id: string | null, account?: string | null) => tagClick(id, account, handleTagSelect, showListOnPhone),');
    expect(page).toContain('selectedKeyword: sidebarTag(selectedKeyword, searchQuery),');
    expect(read('hooks/use-tag-drop.ts')).toContain('await reloadAfterTagDrop(client, fetchEmails);');
    expect(read('components/mail/use-mailbox-navigation.ts')).toContain('&& !isPluginMessageList(searchFilters) && !tagSearch(searchQuery)) return false;');
  });

  // What our code relies on in the sidebar: the highlight by id, and null for a click on the highlighted tag.
  it('the sidebar still highlights by id and sends null for a second click', () => {
    const tags = read('components/layout/sidebar/tags.tsx');

    expect(tags).toContain('const isSelected = selectedKeyword === node.id;');
    expect(tags).toContain('onClick={() => onTagSelect?.(isSelected ? null : node.id)}');
  });
});
