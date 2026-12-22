import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';
import { checkPluginManifest } from '@/lib/extension-package';

const dir = path.resolve(__dirname, '../plugins/lps-mail-tags');
const req = createRequire(import.meta.url);
const manifest = req(path.join(dir, 'manifest.json'));
const plugin = req(path.join(dir, 'index.js'));

describe('plugin lps-mail-tags', () => {
  it('declares its id, no permission, and the setting that is on by default', () => {
    expect(manifest.id).toBe('lps-mail-tags');
    expect(manifest.name).toBe('Mail tags');
    expect(manifest.permissions).toEqual([]);
    expect(manifest.settingsSchema).toEqual({
      filterBeginsWith: {
        type: 'boolean',
        label: 'Tag filter: begins with',
        description: 'The filter of the tag menu keeps only the tags whose name begins with the typed text. When off, it keeps every tag that contains the text.',
        default: true,
      },
    });
  });

  it('has a manifest the app accepts', () => {
    const result = checkPluginManifest(manifest);

    expect(result.errors).toEqual([]);
  });

  it('starts and runs nothing: the host reads the setting', () => {
    expect(plugin.activate()).toBeUndefined();
    expect(Object.keys(plugin)).toEqual(['activate']);
  });
});
