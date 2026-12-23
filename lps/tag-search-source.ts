// The tags that `tag:{tag}` in the search box can name (lps/tag-search.ts): the user's own, then those of the group accounts loaded so far.
// Read from the stores at each search, so a tag made a moment ago is found.
import { formatKeyword } from '@/lib/keyword-format';
import { useSettingsStore } from '@/stores/settings-store';
import { useSharedTagsStore } from '@/stores/shared-tags-store';
import { setTagSearchSource, type SearchTag } from './tag-search';

/** Each tag with its display name as the tag menu shows it. */
export function searchTags(): SearchTag[] {
  const { emailKeywords, nestedTags } = useSettingsStore.getState();
  const lists = [emailKeywords ?? [], ...Object.values(useSharedTagsStore.getState().entries).map((entry) => entry.tags)];

  return lists.flatMap((tags) => tags.map((tag) => ({ id: tag.id, name: formatKeyword(tag.id, tags, nestedTags) })));
}

setTagSearchSource(searchTags);
