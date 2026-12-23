import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildJMAPFilter, DEFAULT_SEARCH_FILTERS, textConditions, textFilter } from '@/lib/jmap/search-utils';
import { useSettingsStore } from '@/stores/settings-store';
import { useSharedTagsStore } from '@/stores/shared-tags-store';
import { setTagSearchSource, tagSearch, typedTagName } from '@/lps/tag-search';
import { searchTags } from '@/lps/tag-search-source';

const TAGS = [
  { id: 'taxes-done', name: 'Taxes Done' },
  { id: 'work', name: 'Work' },
  { id: 'work/clients', name: 'Work/Clients' },
  { id: 'tag-9f3a', name: 'Bills 2026' },
  { id: 'a-b', name: 'a-b' },
  { id: 'tag-77aa', name: 'a b' },
  { id: 'Legacy', name: 'Old Mail' },
];
const has = (id: string) => ({ hasKeyword: `$label:${id}` });

beforeEach(() => setTagSearchSource(() => TAGS));
afterEach(() => setTagSearchSource(searchTags));

describe('tag: in a typed search text', () => {
  it('has no result for a text without a tag word', () => {
    expect(tagSearch('invoice march')).toBeNull();
    expect(tagSearch('')).toBeNull();
  });

  it('leaves a tag: with nothing after it, and one inside quotes, as ordinary text', () => {
    expect(tagSearch('tag:')).toBeNull();
    expect(tagSearch('tag: work')).toBeNull();
    expect(tagSearch('"tag:work now"')).toBeNull();
  });

  it('finds a tag by its whole name, with case ignored and a space typed as -', () => {
    expect(tagSearch('tag:taxes-done')).toEqual({ conditions: [has('taxes-done')], text: '' });
    expect(tagSearch('TAG:Taxes-Done')).toEqual({ conditions: [has('taxes-done')], text: '' });
    expect(tagSearch('tag:bills-2026')).toEqual({ conditions: [has('tag-9f3a')], text: '' });
  });

  it('finds a tag by its id', () => {
    expect(tagSearch('tag:legacy')?.conditions).toEqual([has('Legacy')]);
    expect(tagSearch('tag:old-mail')?.conditions).toEqual([has('Legacy')]);
    expect(tagSearch('tag:tag-9f3a')?.conditions).toEqual([has('tag-9f3a')]);
  });

  it('finds a nested tag by its levels joined with /, and the parent does not include it', () => {
    expect(tagSearch('tag:work/clients')?.conditions).toEqual([has('work/clients')]);
    expect(tagSearch('tag:work')?.conditions).toEqual([has('work')]);
  });

  it('does not match the beginning of a name', () => {
    expect(tagSearch('tag:tax')?.conditions).toEqual([has('tax')]);
  });

  it('keeps the other words, in their order', () => {
    expect(tagSearch('invoice tag:work "final notice" march')).toEqual({ conditions: [has('work')], text: 'invoice  "final notice" march' });
  });

  it('takes each tag word as a condition of its own', () => {
    expect(tagSearch('tag:work tag:taxes-done')?.conditions).toEqual([has('work'), has('taxes-done')]);
  });

  it('matches both tags when a name with - and a name with a space are typed alike', () => {
    expect(tagSearch('tag:a-b')?.conditions).toEqual([{ operator: 'OR', conditions: [has('a-b'), has('tag-77aa')] }]);
  });

  it('sends an unknown name as an id that a keyword may hold', () => {
    expect(tagSearch('tag:No(pe)*{}')?.conditions).toEqual([has('no_pe____')]);
    expect(tagSearch(`tag:${'x'.repeat(300)}`)?.conditions[0].hasKeyword).toHaveLength('$label:'.length + 121);
  });

  it('treats the text as an id when no page handed the tags over', () => {
    setTagSearchSource(null);

    expect(tagSearch('tag:Work')?.conditions).toEqual([has('work')]);
  });

  it('types a name in lower case with one - for each run of spaces', () => {
    expect(typedTagName('  Taxes   Done ')).toBe('taxes-done');
  });
});

describe('tag: in the vendor\'s conditions', () => {
  it('textConditions puts the tag first and splits the rest as before', () => {
    expect(textConditions('tag:work invoice "final notice"')).toEqual([has('work'), { text: 'invoice' }, { text: '"final notice"' }]);
    expect(textConditions('tag:work')).toEqual([has('work')]);
    expect(textConditions('invoice')).toEqual([{ text: 'invoice' }]);
  });

  it('a part that the vendor drops beside another part is dropped beside a tag', () => {
    expect(textConditions('tag:work *')).toEqual([has('work')]);
    expect(textConditions('tag:work ""')).toEqual([has('work')]);
  });

  it('textFilter joins a tag and a word with AND', () => {
    expect(textFilter('tag:work invoice')).toEqual({ operator: 'AND', conditions: [has('work'), { text: 'invoice' }] });
    expect(textFilter('tag:work')).toEqual(has('work'));
  });

  it('a field of the search form keeps tag: as text', () => {
    expect(textConditions('tag:work', 'subject')).toEqual([{ subject: 'tag:work' }]);
  });

  it('buildJMAPFilter joins the tag with the folder', () => {
    expect(buildJMAPFilter('tag:work invoice', DEFAULT_SEARCH_FILTERS, 'mb1')).toEqual({ operator: 'AND', conditions: expect.arrayContaining([has('work'), { text: 'invoice' }, { inMailbox: 'mb1' }]) });
  });
});

describe('the tags of the search', () => {
  const settings = useSettingsStore.getState();
  const shared = useSharedTagsStore.getState();

  afterEach(() => {
    useSettingsStore.setState({ emailKeywords: settings.emailKeywords, nestedTags: settings.nestedTags });
    useSharedTagsStore.setState({ entries: shared.entries });
  });

  it('are the user\'s own and the group accounts\', named as the tag menu names them', () => {
    useSettingsStore.setState({ nestedTags: true, emailKeywords: [{ id: 'work', label: 'Work', color: 'blue' }, { id: 'work/clients', label: 'Key Clients', color: 'red' }] });
    useSharedTagsStore.setState({ entries: { 'login:group': { tags: [{ id: 'team', label: 'Team Mail', color: 'green' }] } } as never });

    expect(searchTags()).toEqual([{ id: 'work', name: 'Work' }, { id: 'work/clients', name: 'Work/Key Clients' }, { id: 'team', name: 'Team Mail' }]);

    setTagSearchSource(searchTags);
    expect(tagSearch('tag:work/key-clients tag:team-mail')?.conditions).toEqual([has('work/clients'), has('team')]);
  });

  it('name a tag by its own label when nesting is off', () => {
    useSettingsStore.setState({ nestedTags: false, emailKeywords: [{ id: 'work/clients', label: 'Key Clients', color: 'red' }] });
    useSharedTagsStore.setState({ entries: {} });

    expect(searchTags()).toEqual([{ id: 'work/clients', name: 'Key Clients' }]);
  });
});
