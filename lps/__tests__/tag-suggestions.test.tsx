// With the vendor's real search box and suggestion list: these tests fail when the list stops drawing or picking our rows.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRequire } from 'node:module';
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SearchBox } from '@/components/search/search-box';
import { DEFAULT_POLICY } from '@/lib/admin/types';
import type { InstalledPlugin } from '@/lib/plugin-types';
import { useEmailStore } from '@/stores/email-store';
import { usePluginStore } from '@/stores/plugin-store';
import { usePolicyStore } from '@/stores/policy-store';
import { useSearchHistoryStore } from '@/stores/search-history-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useSharedTagsStore } from '@/stores/shared-tags-store';
import '@/lps/tag-search-box';
import { setAfterTagPick, tagSuggestions } from '@/lps/tag-suggestions';

vi.mock('@/components/ui/avatar', () => ({ Avatar: () => null }));
vi.mock('@/stores/contact-store', () => {
  const state = { contacts: [], recentRecipients: [], directoryPrincipals: [], getAutocomplete: () => [{ name: 'Tag Team', email: 'tag@example.com' }] };
  const hook = (sel?: (s: typeof state) => unknown) => (typeof sel === 'function' ? sel(state) : state);
  hook.getState = () => state;
  hook.setState = (p: Partial<typeof state>) => Object.assign(state, p);

  return { useContactStore: hook };
});

const manifest = createRequire(import.meta.url)(path.resolve(__dirname, '../plugins/lps-mail-tags/manifest.json'));
const onSubmit = vi.fn();
const afterPick = vi.fn();

function Box() {
  const value = useEmailStore((s) => s.searchQuery);

  return <SearchBox value={value} onChange={(v) => useEmailStore.setState({ searchQuery: v })} onSubmit={onSubmit} onClear={() => {}} onSelectContact={() => {}} />;
}

const field = () => screen.getByRole('combobox') as HTMLInputElement;
const type = (text: string) => { fireEvent.focus(field()); fireEvent.change(field(), { target: { value: text } }); };
const rows = () => screen.queryAllByRole('option').map((el) => el.textContent);
const enter = () => {
  if (fireEvent.keyDown(field(), { key: 'Enter' })) fireEvent.submit(field().closest('form')!);
};

beforeEach(() => {
  onSubmit.mockClear();
  afterPick.mockReset();
  setAfterTagPick(afterPick);
  // The plugin lps-mail-tags is on: the test is "begins with".
  usePolicyStore.setState({ policy: { ...DEFAULT_POLICY, features: { ...DEFAULT_POLICY.features, pluginsEnabled: true } } });
  usePluginStore.setState({ plugins: [{ ...manifest, enabled: true, status: 'running', settings: {} } as unknown as InstalledPlugin] });
  useSearchHistoryStore.setState({ recentSearches: ['tag:work old', 'invoice'] });
  useSharedTagsStore.setState({ entries: {} });
  useSettingsStore.setState({
    nestedTags: true,
    emailKeywords: [
      { id: 'work', label: 'Work', color: 'blue' },
      { id: 'workshop', label: 'Workshop', color: 'red' },
      { id: 'taxes-done', label: 'Taxes Done', color: 'green' },
      { id: 'work/clients', label: 'Clients', color: 'teal' },
    ],
  });
  useEmailStore.setState({ searchQuery: '' });
  render(<Box />);
});
afterEach(() => setAfterTagPick(null));

describe('the rows for a text', () => {
  it('are none unless the last word begins with tag:', () => {
    expect(tagSuggestions('')).toBeNull();
    expect(tagSuggestions('invoice')).toBeNull();
    expect(tagSuggestions('tag:work ')).toBeNull();
    expect(tagSuggestions('tag:work invoice')).toBeNull();
    expect(tagSuggestions('nottag:w')).toBeNull();
    expect(tagSuggestions('"foo tag:w')).toBeNull();
    expect(tagSuggestions('"tag:w"')).toBeNull();
  });

  it('are every tag, by name, when nothing is typed after tag:', () => {
    expect(tagSuggestions('tag:')?.map((r) => r.name)).toEqual(['Taxes Done', 'Work', 'Work/Clients', 'Workshop']);
    expect(tagSuggestions('TAG:')?.every((r) => !r.only)).toBe(true);
  });

  it('are the tags of which a word begins with the typed letters, and the text of each is the box with the word completed', () => {
    expect(tagSuggestions('tag:wo')?.map((r) => [r.name, r.query, r.only])).toEqual([
      ['Work', 'tag:work', false], ['Work/Clients', 'tag:work/clients', false], ['Workshop', 'tag:workshop', false],
    ]);
    expect(tagSuggestions('invoice  tag:DO')).toEqual([{ kind: 'tag', id: 'taxes-done', name: 'Taxes Done', query: 'invoice  tag:taxes-done', only: true }]);
    expect(tagSuggestions('tag:taxes-d')?.map((r) => r.name)).toEqual(['Taxes Done']);
    expect(tagSuggestions('tag:cl')?.map((r) => r.name)).toEqual(['Work/Clients']);
    expect(tagSuggestions('tag:ork')).toEqual([]);
  });

  // The search takes a text as an id or as a name (lps/tag-search.ts), so `tag:a-b` still finds both tags; only the tag with a generated id is found alone.
  it('complete two tags that are typed alike with their ids', () => {
    useSettingsStore.setState({ emailKeywords: [{ id: 'a-b', label: 'a-b', color: 'blue' }, { id: 'tag-77aa', label: 'a b', color: 'red' }] });

    expect(tagSuggestions('tag:a')?.map((r) => r.query)).toEqual(['tag:tag-77aa', 'tag:a-b']);
  });
});

describe('a tag of the user that a group account defines too', () => {
  it('has one row, with the user\'s name for it', () => {
    useSharedTagsStore.setState({ entries: { 'login:group': { tags: [{ id: 'Workshop', label: 'Team workshop', color: 'green' }] } } as never });

    expect(tagSuggestions('tag:works')).toEqual([{ kind: 'tag', id: 'workshop', name: 'Workshop', query: 'tag:workshop', only: true }]);
  });
});

describe('the list of the box', () => {
  it('keeps the focus in the box on a press on the list itself, as on its scroll bar', () => {
    type('tag:');
    const pressed = fireEvent.mouseDown(screen.getByRole('listbox'));

    expect(pressed).toBe(false);
  });

  it('shows only tags under the heading Tags after tag:, and the vendor\'s rows otherwise', () => {
    type('tag:');
    expect(screen.getByText('Tags')).toBeTruthy();
    expect(rows()).toEqual(['Taxes Done', 'Work', 'Work/Clients', 'Workshop']);

    type('tag');
    expect(screen.queryByText('Tags')).toBeNull();
    expect(rows().some((text) => text?.includes('tag:work old'))).toBe(true);
  });

  it('shows no list when no tag matches', () => {
    type('tag:zz');

    expect(rows()).toEqual([]);
    expect(field().getAttribute('aria-expanded')).toBe('false');
  });

  it('a row picked with the arrow keys completes the word and runs the search; the same follows as after Enter in the box', () => {
    // What follows reads the page after the vendor's pick, which closes an open message: it must not run before the search has started.
    const startedBefore: number[] = [];
    afterPick.mockImplementation(() => { startedBefore.push(onSubmit.mock.calls.length); });
    vi.useFakeTimers();
    type('invoice tag:wo');
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    enter();
    expect(afterPick).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    vi.useRealTimers();

    expect(onSubmit.mock.calls).toEqual([['invoice tag:work/clients']]);
    expect(field().value).toBe('invoice tag:work/clients');
    expect(afterPick.mock.calls).toEqual([[field(), 'invoice tag:work/clients']]);
    expect(startedBefore).toEqual([1]);
  });

  it('a row picked with the mouse does the same', () => {
    type('tag:wo');
    fireEvent.mouseDown(screen.getByText('Workshop'));

    expect(onSubmit.mock.calls).toEqual([['tag:workshop']]);
    expect(afterPick.mock.calls).toEqual([[field(), 'tag:workshop']]);
  });

  it('marks the only match, and Enter picks it with no row highlighted', () => {
    type('tag:tax');
    const row = screen.getByRole('option');
    expect(row.style.boxShadow).not.toBe('');
    expect(row.getAttribute('aria-selected')).toBe('false');

    enter();
    expect(onSubmit.mock.calls).toEqual([['tag:taxes-done']]);
    expect(field().value).toBe('tag:taxes-done');
    // The form's submit ran it: what follows a submit is not ours to call a second time.
    expect(afterPick).not.toHaveBeenCalled();
  });

  it('with several matches marks none, and Enter runs the text as typed', () => {
    type('tag:wo');
    expect(screen.getAllByRole('option').every((row) => row.style.boxShadow === '')).toBe(true);

    enter();
    expect(onSubmit.mock.calls).toEqual([['tag:wo']]);
  });

  it('Enter runs a full name as typed when it is also the beginning of another', () => {
    type('tag:work');
    enter();

    expect(onSubmit.mock.calls).toEqual([['tag:work']]);
  });

  it('leaves a row of the vendor\'s kinds to the vendor', () => {
    type('inv');
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    act(() => enter());

    expect(onSubmit.mock.calls).toEqual([['invoice']]);
    expect(afterPick).not.toHaveBeenCalled();
  });
});
