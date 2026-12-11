import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { registerShortcuts } from '@/lib/plugin-sandbox/shortcuts';
import type { SandboxInstance } from '@/lib/plugin-sandbox/host-bridge';
import { DEFAULT_POLICY } from '@/lib/admin/types';
import { usePolicyStore } from '@/stores/policy-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useEmailStore } from '@/stores/email-store';
import { usePluginStore } from '@/stores/plugin-store';
import type { InstalledPlugin } from '@/lib/plugin-types';
import { pluginKeyRecords } from '@/lps/plugin-keys';

function instance(pluginId: string) {
  return { pluginId, invokeHook: vi.fn(async () => undefined) } as unknown as SandboxInstance & { invokeHook: ReturnType<typeof vi.fn> };
}

function setSwitch(on: boolean) {
  usePolicyStore.setState({ policy: { ...DEFAULT_POLICY, features: { ...DEFAULT_POLICY.features, pluginSingleKeysEnabled: on } } });
}

function press(key: string, init: KeyboardEventInit = {}) {
  const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  const outer = vi.fn();
  document.body.addEventListener('keydown', outer);
  document.body.dispatchEvent(ev);
  document.body.removeEventListener('keydown', outer);

  return { defaultPrevented: ev.defaultPrevented, reachedApp: outer.mock.calls.length > 0 };
}

function record(pluginId: string, shortcutId: string) {
  return pluginKeyRecords().find((r) => r.pluginId === pluginId && r.shortcutId === shortcutId);
}

const disposers: Array<() => void> = [];

beforeEach(() => {
  setSwitch(true);
  useSettingsStore.setState({ singleKeyShortcuts: true });
});
afterEach(() => {
  while (disposers.length) disposers.pop()!();
  document.body.innerHTML = '';
});

describe('single keys for plugins', () => {
  it('is off by default', () => {
    expect(DEFAULT_POLICY.features.pluginSingleKeysEnabled).toBe(false);
  });

  it('calls the handler with the context and still lets the key reach the page', () => {
    const plugin = instance('hello');
    disposers.push(registerShortcuts(plugin, [{ id: 'hi', keys: 'l', label: 'Hello' }]));

    const result = press('l');

    expect(plugin.invokeHook).toHaveBeenCalledTimes(1);
    expect(plugin.invokeHook).toHaveBeenCalledWith('shortcut:hi', [
      { layerOpen: false, path: window.location.pathname, selectedEmailIds: [], openEmailId: null },
    ]);
    expect(result.defaultPrevented).toBe(true);
    expect(result.reachedApp).toBe(true);
  });

  it('leaves the key to the app while the admin switch is off, and works once it is on, without a new registration', () => {
    setSwitch(false);
    const plugin = instance('hello');
    disposers.push(registerShortcuts(plugin, [{ id: 'hi', keys: 'l', label: 'Hello' }]));

    const off = press('l');

    expect(plugin.invokeHook).not.toHaveBeenCalled();
    expect(off.defaultPrevented).toBe(false);

    setSwitch(true);
    press('l');

    expect(plugin.invokeHook).toHaveBeenCalledTimes(1);
  });

  it('reads a policy without the switch as off', () => {
    const features = { ...DEFAULT_POLICY.features } as Record<string, boolean>;
    delete features.pluginSingleKeysEnabled;
    usePolicyStore.setState({ policy: { ...DEFAULT_POLICY, features: features as unknown as typeof DEFAULT_POLICY.features } });
    const plugin = instance('hello');
    disposers.push(registerShortcuts(plugin, [{ id: 'hi', keys: 'l', label: 'Hello' }]));

    press('l');

    expect(plugin.invokeHook).not.toHaveBeenCalled();
  });

  it('leaves the key to the app when the user turned single-key shortcuts off', () => {
    useSettingsStore.setState({ singleKeyShortcuts: false });
    const plugin = instance('hello');
    disposers.push(registerShortcuts(plugin, [{ id: 'hi', keys: 'l', label: 'Hello' }]));

    const result = press('l');

    expect(plugin.invokeHook).not.toHaveBeenCalled();
    expect(result.defaultPrevented).toBe(false);
  });

  it('ignores a held key', () => {
    const plugin = instance('hello');
    disposers.push(registerShortcuts(plugin, [{ id: 'hi', keys: 'l', label: 'Hello' }]));

    press('l');
    const held = press('l', { repeat: true });
    press('l', { repeat: true });

    expect(plugin.invokeHook).toHaveBeenCalledTimes(1);
    // The plugin still has the key: the app's own shortcut must not run on the repeats.
    expect(held.defaultPrevented).toBe(true);
  });

  it('leaves a held key to the app while the switch is off', () => {
    setSwitch(false);
    const plugin = instance('hello');
    disposers.push(registerShortcuts(plugin, [{ id: 'hi', keys: 'l', label: 'Hello' }]));

    expect(press('l', { repeat: true }).defaultPrevented).toBe(false);
  });

  it('still repeats a held key with a modifier, as before', () => {
    const plugin = instance('notes');
    disposers.push(registerShortcuts(plugin, [{ id: 'new', keys: 'Alt+N', label: 'New note' }]));

    press('n', { altKey: true });
    press('n', { altKey: true, repeat: true });

    expect(plugin.invokeHook).toHaveBeenCalledTimes(2);
  });

  it('matches a digit key', () => {
    const plugin = instance('hello');
    disposers.push(registerShortcuts(plugin, [{ id: 'one', keys: '1', label: 'One' }]));

    press('1', { code: 'Digit1' });

    expect(plugin.invokeHook).toHaveBeenCalledTimes(1);
  });

  it('does not count a hidden dialog as an open layer', () => {
    const plugin = instance('hello');
    disposers.push(registerShortcuts(plugin, [{ id: 'hi', keys: 'l', label: 'Hello' }]));
    document.body.innerHTML = '<div hidden><div role="dialog"></div></div>';

    press('l');

    expect(plugin.invokeHook.mock.calls[0][1][0]).toMatchObject({ layerOpen: false });
  });

  it('gives message ids only to a plugin that may read mail', () => {
    useEmailStore.setState({ selectedEmailKeys: new Set(['m1', 'm2']) });
    usePluginStore.setState({ plugins: [
      { id: 'reader', name: 'Reader', enabled: true, permissions: ['ui:keyboard', 'email:read'], grantedPermissions: ['email:read'] },
      { id: 'blind', name: 'Blind', enabled: true, permissions: ['ui:keyboard'] },
    ] as unknown as InstalledPlugin[] });
    const reader = instance('reader');
    const blind = instance('blind');
    disposers.push(registerShortcuts(reader, [{ id: 'a', keys: 'l', label: 'A' }]));
    disposers.push(registerShortcuts(blind, [{ id: 'b', keys: 'm', label: 'B' }]));

    try {
      press('l');
      press('m');

      expect(reader.invokeHook.mock.calls[0][1][0].selectedEmailIds).toHaveLength(2);
      expect(blind.invokeHook.mock.calls[0][1][0].selectedEmailIds).toEqual([]);
    } finally {
      useEmailStore.setState({ selectedEmailKeys: new Set() });
      usePluginStore.setState({ plugins: [] });
    }
  });

  it('tells Shift+L from l', () => {
    const plugin = instance('hello');
    disposers.push(registerShortcuts(plugin, [{ id: 'big', keys: 'Shift+L', label: 'Big' }]));

    press('l');
    expect(plugin.invokeHook).not.toHaveBeenCalled();

    press('L', { shiftKey: true });
    expect(plugin.invokeHook).toHaveBeenCalledTimes(1);
  });

  it('matches a symbol key written with Shift', () => {
    const plugin = instance('hello');
    disposers.push(registerShortcuts(plugin, [{ id: 'hash', keys: 'Shift+#', label: 'Hash' }]));

    press('#', { shiftKey: true });

    expect(plugin.invokeHook).toHaveBeenCalledTimes(1);
  });

  it('reports an open menu and an open dialog without aria-modal in the context', () => {
    const plugin = instance('hello');
    disposers.push(registerShortcuts(plugin, [{ id: 'hi', keys: 'l', label: 'Hello' }]));

    document.body.innerHTML = '<div role="menu"></div>';
    press('l');
    document.body.innerHTML = '<div role="dialog"></div>';
    press('l');

    expect(plugin.invokeHook.mock.calls[0][1][0]).toMatchObject({ layerOpen: true });
    expect(plugin.invokeHook.mock.calls[1][1][0]).toMatchObject({ layerOpen: true });
  });

  it('does not fire while the user types in a field', () => {
    const plugin = instance('hello');
    disposers.push(registerShortcuts(plugin, [{ id: 'hi', keys: 'l', label: 'Hello' }]));
    document.body.innerHTML = '<input id="f" />';
    const field = document.getElementById('f')!;

    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true, cancelable: true }));

    expect(plugin.invokeHook).not.toHaveBeenCalled();
  });

  it('keeps the empty argument list for a key with a modifier, with the switch off too', () => {
    setSwitch(false);
    const plugin = instance('notes');
    disposers.push(registerShortcuts(plugin, [{ id: 'new', keys: 'Alt+N', label: 'New note' }]));

    press('n', { altKey: true });

    expect(plugin.invokeHook).toHaveBeenCalledWith('shortcut:new', []);
  });

  it('still refuses a reserved key, a named key and a plain Ctrl key, and records why', () => {
    const plugin = instance('grabber');
    disposers.push(registerShortcuts(plugin, [
      { id: 'esc', keys: 'Escape', label: 'x' },
      { id: 'up', keys: 'ArrowUp', label: 'x' },
      { id: 'find', keys: 'Ctrl+F', label: 'x' },
      { id: 'none', keys: 'Shift', label: 'x' },
    ]));

    press('Escape');
    press('ArrowUp');

    expect(plugin.invokeHook).not.toHaveBeenCalled();
    expect(record('grabber', 'esc')?.refused).toBe('reserved');
    expect(record('grabber', 'up')?.refused).toBe('not-allowed');
    expect(record('grabber', 'find')?.refused).toBe('not-allowed');
    expect(record('grabber', 'none')?.refused).toBe('unparsed');
  });

  it('forgets a plugin\'s keys when the plugin unloads', () => {
    const dispose = registerShortcuts(instance('gone'), [{ id: 'a', keys: 'l', label: 'A' }, { id: 'esc', keys: 'Escape', label: 'x' }]);

    expect(pluginKeyRecords().filter((r) => r.pluginId === 'gone')).toHaveLength(2);
    dispose();

    expect(pluginKeyRecords().filter((r) => r.pluginId === 'gone')).toHaveLength(0);
  });

  it('gives a key to the first plugin and records the second as taken, once for two loads', () => {
    const first = instance('first');
    const second = instance('second');
    disposers.push(registerShortcuts(first, [{ id: 'a', keys: 'l', label: 'A' }]));
    disposers.push(registerShortcuts(second, [{ id: 'b', keys: 'l', label: 'B' }]));
    disposers.push(registerShortcuts(second, [{ id: 'b', keys: 'l', label: 'B' }]));

    press('l');

    expect(first.invokeHook).toHaveBeenCalledTimes(1);
    expect(second.invokeHook).not.toHaveBeenCalled();
    expect(record('first', 'a')).toMatchObject({ single: true, refused: null });
    expect(record('second', 'b')?.refused).toBe('taken');
    expect(pluginKeyRecords().filter((r) => r.pluginId === 'second')).toHaveLength(1);
  });
});
