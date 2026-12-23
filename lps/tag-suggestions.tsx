// The list of matching tags under the search box, while the word being typed begins with `tag:`. The vendor's list
// (components/search/search-box.tsx, search-suggestions.tsx) then shows these rows only: no recent searches, no contacts.
import { useKeywordFormat } from '@/hooks/use-keyword-format';
import { cn } from '@/lib/cn';
import { tagFilterMatches } from './tag-filter';
import { PART, typedTagName } from './tag-search';
import { searchTags } from './tag-search-source';

/** A row of the vendor's suggestion list. A pick puts `query` in the box and runs it, as a pick of a recent search. */
export interface TagSuggestion {
  kind: 'tag';
  id: string;
  name: string;
  /** The text of the box with the word being typed completed to this tag. */
  query: string;
  /** The single match of at least one typed letter: marked, and Enter picks it with no row highlighted. */
  only: boolean;
}

const TAG_WORD = /^tag:(.*)$/i;
const FIELD = '[data-search-input]';
// The mark of the only match, as in the tag menu (lps/tag-filter.ts).
const ONLY_MARK = 'inset 3px 0 0 #1a73e8';

let afterPick: ((field: HTMLInputElement, query: string) => void) | null = null;

/** The page hands over what follows a search started from the box (the focus leaves it, the first result gets the cursor). */
export function setAfterTagPick(then: ((field: HTMLInputElement, query: string) => void) | null): void {
  afterPick = then;
}

/** A tag row was picked and the vendor's list has started its search: the same follows as after Enter in the box. */
export function tagPicked(query: string): void {
  const field = document.querySelector<HTMLInputElement>(FIELD);
  if (field) afterPick?.(field, query);
}

/** The tag rows for the text of the box; null when its last word does not begin with `tag:`, so the vendor's rows show. */
export function tagSuggestions(draft: string): TagSuggestion[] | null {
  // The word being typed: the last part of the text as the search splits it, with nothing after it. Inside quotes `tag:` is ordinary text.
  const last = [...draft.matchAll(PART)].at(-1);
  const found = last && last.index + last[0].length === draft.length ? TAG_WORD.exec(last[0]) : null;
  if (!last || !found) return null;

  const typed = found[1].toLowerCase();
  const before = draft.slice(0, last.index);
  // One row for each id: a group account can define a tag that the user has too.
  const byId = new Map(searchTags().map((tag) => [tag.id.toLowerCase(), tag] as const).reverse());
  const tags = [...byId.values()].map((tag) => ({ ...tag, typedName: typedTagName(tag.name) }));
  const count = (typedName: string) => tags.filter((tag) => tag.typedName === typedName).length;
  // The test of the tag menu, on the name as it is typed: "do" keeps "taxes-done".
  const rows = tags
    .filter((tag) => !typed || tagFilterMatches(tag.typedName, typed))
    .sort((a, b) => a.name.localeCompare(b.name))
    // Two tags that are typed alike are told apart by their ids.
    .map((tag): TagSuggestion => ({ kind: 'tag', id: tag.id, name: tag.name, query: `${before}tag:${count(tag.typedName) === 1 ? tag.typedName : tag.id}`, only: false }));

  if (rows.length === 1 && typed) rows[0].only = true;

  return rows;
}

interface RowProps {
  id: string;
  suggestion: TagSuggestion;
  selected: boolean;
  first: boolean;
  onSelect: (suggestion: TagSuggestion) => void;
}

// A press on the list itself, as on its scroll bar, would take the focus from the box and close the list; the vendor stops it on the rows only.
if (typeof document !== 'undefined') {
  document.addEventListener('mousedown', (e) => {
    const list = e.target instanceof Element && e.target.matches('[role="listbox"]') ? e.target : null;
    if (list && document.querySelector(`${FIELD}[aria-controls="${list.id}"]`)) e.preventDefault();
  }, true);
}

/** One tag row, drawn as the vendor's rows; the first one carries the heading. */
export function TagSuggestionRow({ id, suggestion, selected, first, onSelect }: RowProps) {
  const { tagColor } = useKeywordFormat();

  return (
    <div>
      {first && <div className="px-3 pt-1 pb-0.5 text-[0.6875rem] font-medium text-muted-foreground">Tags</div>}
      <div
        id={id}
        role="option"
        aria-selected={selected}
        data-lps-tag-query={suggestion.query}
        className={cn('w-full px-3 py-2 text-start text-sm flex items-center gap-2 cursor-pointer', selected ? 'bg-accent text-accent-foreground' : suggestion.only ? 'bg-muted' : 'hover:bg-muted')}
        style={suggestion.only ? { boxShadow: ONLY_MARK } : undefined}
        onMouseDown={(e) => {
          e.preventDefault();
          onSelect(suggestion);
          tagPicked(suggestion.query);
        }}
      >
        <span className={cn('w-3 h-3 rounded-full shrink-0', tagColor(suggestion.id).dot)} aria-hidden />
        <span className="flex-1 truncate">{suggestion.name}</span>
      </div>
    </div>
  );
}
