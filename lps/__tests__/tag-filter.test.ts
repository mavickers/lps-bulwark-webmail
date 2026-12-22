import { beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { InstalledPlugin } from '@/lib/plugin-types';
import { DEFAULT_POLICY } from '@/lib/admin/types';
import { usePluginStore } from '@/stores/plugin-store';
import { usePolicyStore } from '@/stores/policy-store';
import { BEGINS_WITH_KEY, TAG_PLUGIN, tagFilterMatches } from '@/lps/tag-filter';

const manifest = createRequire(import.meta.url)(path.resolve(__dirname, '../plugins/lps-mail-tags/manifest.json'));

// The plugin as the store holds it: the manifest's schema, and only the settings the user changed.
function install(over: Partial<InstalledPlugin> = {}): void {
  const plugin = { ...manifest, enabled: true, status: 'running', settings: {}, ...over } as unknown as InstalledPlugin;

  usePluginStore.setState({ plugins: [plugin] });
}

describe('the filter of the tag menu', () => {
  beforeEach(() => {
    usePluginStore.setState({ plugins: [] });
    usePolicyStore.setState({ policy: { ...DEFAULT_POLICY, features: { ...DEFAULT_POLICY.features, pluginsEnabled: true } } });
  });

  it('is the vendor\'s "contains" without the plugin', () => {
    expect(tagFilterMatches('Offers', 'f')).toBe(true);
    expect(tagFilterMatches('Offers', 'x')).toBe(false);
  });

  it('keeps only the names that begin with the text once the plugin is on, with the setting untouched', () => {
    install();

    expect(tagFilterMatches('Family', 'f')).toBe(true);
    expect(tagFilterMatches('Family', 'fam')).toBe(true);
    expect(tagFilterMatches('Offers', 'f')).toBe(false);
    expect(tagFilterMatches('Family', 'amily')).toBe(false);
  });

  it('keeps a name when a later word of it begins with the text', () => {
    install();

    expect(tagFilterMatches('Old Clients', 'cli')).toBe(true);
    expect(tagFilterMatches('Old Clients', 'old c')).toBe(true);
    expect(tagFilterMatches('taxes', 'tax')).toBe(true);
    expect(tagFilterMatches('taxes-done', 'tax')).toBe(true);
    expect(tagFilterMatches('taxes-done', 'do')).toBe(true);
    expect(tagFilterMatches('taxes-done', 'one')).toBe(false);
    expect(tagFilterMatches('Old Clients', 'lients')).toBe(false);
    expect(tagFilterMatches('anna banana', 'na')).toBe(false);
    expect(tagFilterMatches('Été Écoles', 'éc')).toBe(true);
    expect(tagFilterMatches('Année', 'e')).toBe(false);
    expect(tagFilterMatches('2024 tax', '20')).toBe(true);
    expect(tagFilterMatches('a2024', '20')).toBe(false);
  });

  it('reads a text that starts with a separator as it is', () => {
    install();

    expect(tagFilterMatches('taxes-done', '-do')).toBe(true);
    expect(tagFilterMatches('Work/Done', '/done')).toBe(true);
    expect(tagFilterMatches('taxes-done', '-x')).toBe(false);
  });

  it('does not start a word inside a character of two units or after a mark', () => {
    install();

    expect(tagFilterMatches('𠮷野家', '野')).toBe(false);
    expect(tagFilterMatches('𝐀bc', 'bc')).toBe(false);
    expect(tagFilterMatches('e\u0301te\u0301', 'te')).toBe(false);
    expect(tagFilterMatches('İstanbul', 's')).toBe(false);
    expect(tagFilterMatches('𠮷 野家', '野')).toBe(true);
  });

  it('keeps a nested tag when the whole name or one of its levels begins with the text', () => {
    install();

    expect(tagFilterMatches('Work/Family', 'f')).toBe(true);
    expect(tagFilterMatches('Work/Family', 'w')).toBe(true);
    expect(tagFilterMatches('Work/Family', 'work/f')).toBe(true);
    expect(tagFilterMatches('Work/Offers', 'f')).toBe(false);
  });

  it('is "contains" with the setting off and with the plugin off', () => {
    install({ settings: { [BEGINS_WITH_KEY]: false } });
    expect(tagFilterMatches('Offers', 'f')).toBe(true);

    install({ enabled: false, status: 'disabled' });
    expect(tagFilterMatches('Offers', 'f')).toBe(true);
  });

  it('is "contains" while the admin has plugins switched off', () => {
    install();
    usePolicyStore.setState({ policy: DEFAULT_POLICY });

    expect(DEFAULT_POLICY.features.pluginsEnabled).toBe(false);
    expect(tagFilterMatches('Offers', 'f')).toBe(true);
  });

  it('takes the default, "begins with", for a stored value that is not true or false', () => {
    install({ settings: { [BEGINS_WITH_KEY]: 'no' } });

    expect(tagFilterMatches('Offers', 'f')).toBe(false);
  });

  it('reads the plugin and the key that the manifest declares', () => {
    expect(manifest.id).toBe(TAG_PLUGIN);
    expect(Object.keys(manifest.settingsSchema)).toEqual([BEGINS_WITH_KEY]);
  });

  it('is what the vendor\'s tag menu filters with: fails if a vendor merge drops our two lines', () => {
    const source = readFileSync(path.resolve(__dirname, '../../components/email/tag-picker.tsx'), 'utf8');

    expect(source).toContain('import { tagFilterMatches } from "@/lps/tag-filter";');
    expect(source).toContain('tagFilterMatches(tagName(id), trimmedQuery)');
    expect(source).toContain('const trimmedQuery = query.trim().toLowerCase();');
    expect(source).not.toContain('.includes(trimmedQuery)');
  });
});
