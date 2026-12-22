// The test of the filter field in the tag menu (components/email/tag-picker.tsx). The vendor's test is "contains";
// the setting of the plugin lps-mail-tags makes it "begins with".
import { effectiveSettings } from '@/lib/plugin-settings';
import { usePluginStore } from '@/stores/plugin-store';

/** The plugin that holds the setting, and the setting's key in its manifest. */
export const TAG_PLUGIN = 'lps-mail-tags';
export const BEGINS_WITH_KEY = 'filterBeginsWith';

// Read from the plugin store at each use, not through a call of the plugin: the store has the value before the plugin's frame starts.
function beginsWith(): boolean {
  const plugin = usePluginStore.getState().plugins.find((p) => p.id === TAG_PLUGIN);

  return !!plugin?.enabled && effectiveSettings(plugin)[BEGINS_WITH_KEY] === true;
}

// A letter or a digit; every other character ends a word, so "-", "/" and a space all start a new one.
const WORD_CHARACTER = /[\p{L}\p{N}]/u;

/**
 * Whether a tag stays in the filtered list. `query` is trimmed and in lower case, as the tag menu passes it.
 * With "begins with", the name or one of its words must begin with the text: "do" keeps "taxes-done" and "Work/Done".
 */
export function tagFilterMatches(name: string, query: string): boolean {
  const lower = name.toLowerCase();

  if (!beginsWith()) return lower.includes(query);

  for (let at = lower.indexOf(query); at !== -1; at = lower.indexOf(query, at + 1)) {
    if (at === 0 || !WORD_CHARACTER.test(lower[at - 1])) return true;
  }

  return false;
}
