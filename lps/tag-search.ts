// `tag:{tag}` in the typed search text, as `label:` in Gmail. Called from the vendor's textConditions (lib/jmap/search-utils.ts),
// the one place where every search path turns the typed text into conditions. Imports no stores, as that file:
// the tags come from the source that lps/tag-search-source.ts registers.

/** A tag as the search sees it: its id and its display name in full (`Work/Clients` for a nested one). */
export interface SearchTag {
  id: string;
  name: string;
}

/** What the typed text holds: one condition for each `tag:` word, and the text without those words. */
export interface TagSearch {
  conditions: Record<string, string>[];
  text: string;
}

const KEYWORD_PREFIX = '$label:';
// The vendor's parts of a search text (SEARCH_PART_RE): a quoted phrase, or a run without a space.
export const PART = /"[^"]*"?|\S+/g;
const TAG_WORD = /^tag:(.+)$/i;
// Not allowed in a JMAP keyword (RFC 8621, 4.1.1); a server refuses the whole search for one.
const NOT_IN_KEYWORD = /[^\x21-\x7e]|[(){}\]%*"\\]/g;
const MAX_ID = 121;

let source: (() => SearchTag[]) | null = null;

/** The page hands over how to read the tags; null takes it back. */
export function setTagSearchSource(read: (() => SearchTag[]) | null): void {
  source = read;
}

/** A name as it is typed after `tag:`: in lower case, each run of spaces as one `-`. */
export function typedTagName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, '-');
}

// The ids of the tags with this name or id. A name with `-` and a name with a space in the same place are typed alike: both match.
function knownIds(typed: string): string[] {
  const wanted = typed.toLowerCase();
  const ids = new Map<string, string>();

  for (const tag of source?.() ?? []) {
    if (tag.id.toLowerCase() === wanted || typedTagName(tag.name) === wanted) ids.set(tag.id.toLowerCase(), tag.id);
  }

  return [...ids.values()];
}

function idsFor(typed: string): string[] {
  const ids = knownIds(typed);

  // No such tag: an id that no message has, so the search finds nothing (as Gmail). A keyword that nobody named is found by its id.
  return ids.length > 0 ? ids : [typed.toLowerCase().replace(NOT_IN_KEYWORD, '_').slice(0, MAX_ID)];
}

/** The id of the tag, when the text is one `tag:` word and nothing else, and the word names exactly one tag; else null. */
export function onlyTag(raw: string): string | null {
  const parts = raw.match(PART) ?? [];
  const typed = parts.length === 1 ? TAG_WORD.exec(parts[0])?.[1] : undefined;
  const ids = typed === undefined ? [] : knownIds(typed);

  return ids.length === 1 ? ids[0] : null;
}

/** The `tag:` word that finds this tag alone: its name as it is typed, or its id when the name would find another tag too. */
export function tagWord(id: string): string {
  const tag = (source?.() ?? []).find((t) => t.id.toLowerCase() === id.toLowerCase());
  const byName = tag ? `tag:${typedTagName(tag.name)}` : '';

  return tag && onlyTag(byName)?.toLowerCase() === tag.id.toLowerCase() ? byName : `tag:${id}`;
}

function condition(typed: string): Record<string, string> {
  const conditions = idsFor(typed).map((id) => ({ hasKeyword: `${KEYWORD_PREFIX}${id}` }));

  // The vendor's type has no place for an operator; its callers pass the conditions on as they are.
  return conditions.length === 1 ? conditions[0] : { operator: 'OR', conditions } as unknown as Record<string, string>;
}

/** The `tag:` words of a typed search text. Null when it has none; a `tag:` with nothing after it and one inside quotes are ordinary text. */
export function tagSearch(raw: string): TagSearch | null {
  const conditions: Record<string, string>[] = [];
  const text = raw.replace(PART, (part) => {
    const typed = TAG_WORD.exec(part)?.[1];
    if (typed === undefined) return part;

    conditions.push(condition(typed));

    return '';
  });

  return conditions.length > 0 ? { conditions, text: text.trim() } : null;
}
