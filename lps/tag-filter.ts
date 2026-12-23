// The test of the filter field in the tag menu (components/email/tag-picker.tsx). The vendor's test is "contains";
// the setting of the plugin lps-mail-tags makes it "begins with". While that plugin is on, the only match is marked and Enter in the field picks it.
import { effectiveSettings } from '@/lib/plugin-settings';
import { usePluginStore } from '@/stores/plugin-store';
import { usePolicyStore } from '@/stores/policy-store';

/** The plugin that holds the setting, and the setting's key in its manifest. */
export const TAG_PLUGIN = 'lps-mail-tags';
export const BEGINS_WITH_KEY = 'filterBeginsWith';

const PLUGIN_ON = 'data-lps-mail-tags';
// How long Enter waits for its tag to change before it leaves the menu open.
const PICK_WAIT_MS = 2000;
/** The single row that the filter leaves: the field holds text, and the list after it has one row. A row of the unfiltered list has a wrapper of its own and never matches. */
export const ONLY_MATCH = `html[${PLUGIN_ON}] [role="menu"] div:has(> svg + input[type="text"]:not(:placeholder-shown)) + div > [role="menuitemcheckbox"]:only-child`;
const ONLY_MATCH_RULES = `
${ONLY_MATCH} { --lps-mark: #1a73e8; background-color: var(--color-muted); box-shadow: inset 3px 0 0 var(--lps-mark); }
.dark ${ONLY_MATCH} { --lps-mark: #8ab4f8; }
`;

// Read from the stores at each use, not through a call of the plugin: the store has the value before the plugin's frame starts.
function tagPlugin() {
  if (usePolicyStore.getState().policy?.features?.pluginsEnabled === false) return undefined;

  return usePluginStore.getState().plugins.find((p) => p.id === TAG_PLUGIN && p.enabled);
}

function beginsWith(): boolean {
  const plugin = tagPlugin();

  return !!plugin && effectiveSettings(plugin)[BEGINS_WITH_KEY] === true;
}

// A letter, a digit or a mark on one; every other character ends a word, so "-", "/" and a space all start a new one.
const WORD_CHARACTER = /[\p{L}\p{N}\p{M}]/u;

// The character before a position, whole when it takes two units of the string.
function characterBefore(text: string, at: number): string {
  return [...text.slice(Math.max(0, at - 2), at)].pop() ?? '';
}

/**
 * Whether a tag stays in the filtered list. `query` is trimmed and in lower case, as the tag menu passes it.
 * With "begins with", the name or one of its words must begin with the text: "do" keeps "taxes-done" and "Work/Done".
 */
export function tagFilterMatches(name: string, query: string): boolean {
  const lower = name.toLowerCase();

  // A text that starts with a separator ("-done") names its own word start.
  if (!beginsWith() || !WORD_CHARACTER.test(String.fromCodePoint(query.codePointAt(0) ?? 0))) return lower.includes(query);

  for (let at = lower.indexOf(query); at !== -1; at = lower.indexOf(query, at + 1)) {
    if (at === 0 || !WORD_CHARACTER.test(characterBefore(lower, at))) return true;
  }

  return false;
}

// The filter field has the search icon beside it; the field for a new tag has not.
function isFilterField(el: EventTarget | null): el is HTMLInputElement {
  return el instanceof HTMLInputElement && el.type === 'text' && !!el.parentElement?.querySelector(':scope > svg') && !!el.closest('[role="menu"]');
}

// Ends the wait for the tag of the last Enter.
let pickWait: (() => void) | null = null;

// Enter in the filter field with one tag left: a click on that tag; once the tag has changed, the menu closes as with Escape.
function pickOnlyMatch(e: KeyboardEvent): void {
  // 229: Safari reports the Enter that confirms composed text without isComposing.
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || e.repeat || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!isFilterField(e.target) || !e.target.value.trim() || !tagPlugin()) return;

  const field = e.target;
  const rows = field.closest('[role="menu"]')?.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]:not(:has([data-menu-label]))');

  if (rows?.length !== 1) return;

  // Immediate: a menu's own key handler is on the window too, and would open a tag submenu again after it closed.
  e.preventDefault();
  e.stopImmediatePropagation();
  closeAfterChange(field, rows[0]);
  rows[0].click();
}

// The page can drop a click (a write is still going on), so the menu closes only when the row shows the change.
function closeAfterChange(field: HTMLInputElement, row: HTMLElement): void {
  pickWait?.();

  const observer = new MutationObserver(() => {
    end();
    // Only while the menu is there: an Escape that no menu takes would close the open message.
    if (field.isConnected) field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  });
  const timer = setTimeout(() => end(), PICK_WAIT_MS);
  const end = () => {
    observer.disconnect();
    clearTimeout(timer);
    pickWait = null;
  };

  pickWait = end;
  observer.observe(row, { attributes: true, attributeFilter: ['aria-checked'] });
}

// The mark of the only match, as the mark of a row under the arrow keys (lps/plugin-api.ts). The rules apply while <html> carries the attribute.
function showOnlyMatch(): void {
  document.documentElement.toggleAttribute(PLUGIN_ON, !!tagPlugin());
}

if (typeof window !== 'undefined') {
  const style = document.createElement('style');

  style.id = 'lps-tag-filter';
  style.textContent = ONLY_MATCH_RULES;
  document.head.appendChild(style);
  usePluginStore.subscribe(showOnlyMatch);
  usePolicyStore.subscribe(showOnlyMatch);
  showOnlyMatch();
  window.addEventListener('keydown', pickOnlyMatch, true);
}
