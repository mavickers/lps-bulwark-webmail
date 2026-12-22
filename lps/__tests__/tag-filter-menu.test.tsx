/** The tag menu itself with the plugin in the store: the filter as drawn, and Enter in the filter field. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TagPicker } from '@/components/email/tag-picker';
import { DEFAULT_POLICY } from '@/lib/admin/types';
import type { InstalledPlugin } from '@/lib/plugin-types';
import { usePluginStore } from '@/stores/plugin-store';
import { usePolicyStore } from '@/stores/policy-store';
import { useSettingsStore, type KeywordDefinition } from '@/stores/settings-store';
import { ONLY_MATCH } from '@/lps/tag-filter';

const manifest = createRequire(import.meta.url)(path.resolve(__dirname, '../plugins/lps-mail-tags/manifest.json'));
const NAMES = ['Taxes', 'Taxes-done', 'Offers', 'Family', 'Old Clients', 'Bank', 'Car', 'House', 'School', 'Travel', 'Work'];
const TAGS: KeywordDefinition[] = NAMES.map((label) => ({ id: label.toLowerCase().replace(' ', '-'), label, color: 'blue' }));
const onToggle = vi.fn();
const escapes = vi.fn();
const noteEscape = (e: KeyboardEvent) => { if (e.key === 'Escape') escapes(); };

function plugins(enabled: boolean, pluginsEnabled = true): void {
  usePluginStore.setState({ plugins: [{ ...manifest, enabled, status: enabled ? 'running' : 'disabled', settings: {} } as unknown as InstalledPlugin] });
  usePolicyStore.setState({ policy: { ...DEFAULT_POLICY, features: { ...DEFAULT_POLICY.features, pluginsEnabled } } });
}

function type(text: string): HTMLInputElement {
  const field = screen.getByLabelText<HTMLInputElement>('tag_filter_placeholder');

  fireEvent.change(field, { target: { value: text } });

  return field;
}

const shown = () => screen.queryAllByRole('menuitemcheckbox').map((row) => row.textContent);
const enter = (field: HTMLElement, init: KeyboardEventInit = {}) => fireEvent.keyDown(field, { key: 'Enter', ...init });

describe('the tag menu with the plugin lps-mail-tags', () => {
  beforeEach(() => {
    onToggle.mockReset();
    escapes.mockReset();
    useSettingsStore.setState({ emailKeywords: TAGS, nestedTags: false });
    plugins(true);
    window.addEventListener('keydown', noteEscape);
    render(<div role="menu"><TagPicker selectedIds={[]} onToggle={onToggle} /></div>);
  });
  afterEach(() => {
    window.removeEventListener('keydown', noteEscape);
    cleanup();
  });

  it('lists the tags of which a word begins with the text', () => {
    type('tax');
    expect(shown()).toEqual(['Taxes', 'Taxes-done']);

    type('f');
    expect(shown()).toEqual(['Family']);

    type('cli');
    expect(shown()).toEqual(['Old Clients']);
  });

  it('lists as the vendor does with the plugin off, and with plugins switched off by the admin', () => {
    plugins(false);
    type('f');
    expect(shown()).toEqual(['Offers', 'Family']);

    plugins(true, false);
    type('ff');
    expect(shown()).toEqual(['Offers']);
  });

  it('picks the only match on Enter, closes the menu as Escape does, and the app does not see the Enter', () => {
    const field = type('fam');

    expect(enter(field)).toBe(false);
    expect(onToggle).toHaveBeenCalledExactlyOnceWith('family');
    expect(escapes).toHaveBeenCalledOnce();
  });

  it('marks the only match, and no row with two matches, with no text, with spaces only or with the plugin off', () => {
    const marked = () => Array.from(document.querySelectorAll(ONLY_MATCH)).map((row) => row.textContent);

    expect(document.getElementById('lps-tag-filter')?.textContent).toContain(ONLY_MATCH);
    type('fam');
    expect(marked()).toEqual(['Family']);

    type('tax');
    expect(marked()).toEqual([]);
    type('');
    expect(marked()).toEqual([]);
    type('  ');
    expect(marked()).toEqual([]);

    type('fam');
    plugins(false);
    expect(shown()).toEqual(['Family']);
    expect(marked()).toEqual([]);
  });

  it('does nothing on Enter with two matches, with none, with no text, with a modifier or while a character is composed', () => {
    expect(enter(type('tax'))).toBe(true);
    expect(enter(type('zzz'))).toBe(true);
    expect(enter(type('  '))).toBe(true);
    expect(enter(type('fam'), { shiftKey: true })).toBe(true);
    expect(enter(type('fam'), { isComposing: true })).toBe(true);

    expect(onToggle).not.toHaveBeenCalled();
    expect(escapes).not.toHaveBeenCalled();
  });

  it('leaves Enter to the vendor with the plugin off, and in the field for a new tag', () => {
    plugins(false);
    expect(enter(type('offers'))).toBe(true);
    expect(onToggle).not.toHaveBeenCalled();

    plugins(true);
    type('fam');
    fireEvent.click(screen.getByTestId('tag-picker-new'));
    enter(screen.getByLabelText('new_tag_placeholder'));
    expect(onToggle).not.toHaveBeenCalled();
    expect(escapes).not.toHaveBeenCalled();
  });
});
