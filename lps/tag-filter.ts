// The test of the filter field in the tag menu (components/email/tag-picker.tsx). The vendor's test is "contains";
// the setting of the plugin lps-mail-tags makes it "begins with".
import { KEYWORD_SEPARATOR } from '@/lib/keyword-nesting';
import { effectiveSettings } from '@/lib/plugin-settings';
import { usePluginStore } from '@/stores/plugin-store';
import { useSettingsStore } from '@/stores/settings-store';

/** The plugin that holds the setting, and the setting's key in its manifest. */
export const TAG_PLUGIN = 'lps-mail-tags';
export const BEGINS_WITH_KEY = 'filterBeginsWith';

// Read from the plugin store at each use, not through a call of the plugin: the store has the value before the plugin's frame starts.
function beginsWith(): boolean {
  const plugin = usePluginStore.getState().plugins.find((p) => p.id === TAG_PLUGIN);

  return !!plugin?.enabled && effectiveSettings(plugin)[BEGINS_WITH_KEY] === true;
}

/**
 * Whether a tag stays in the filtered list. `query` is trimmed and in lower case, as the tag menu passes it.
 * With "begins with" and nested tags on, a tag also stays when one of its levels begins with the text.
 */
export function tagFilterMatches(name: string, query: string): boolean {
  const lower = name.toLowerCase();

  if (!beginsWith()) return lower.includes(query);
  if (lower.startsWith(query)) return true;

  return useSettingsStore.getState().nestedTags && lower.split(KEYWORD_SEPARATOR).some((level) => level.trimStart().startsWith(query));
}
