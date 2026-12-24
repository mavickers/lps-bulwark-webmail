import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { registerShortcuts } from '@/lib/plugin-sandbox/shortcuts';
import type { SandboxInstance } from '@/lib/plugin-sandbox/host-bridge';
import { DEFAULT_POLICY } from '@/lib/admin/types';
import { usePolicyStore } from '@/stores/policy-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useEmailStore } from '@/stores/email-store';
import { usePluginStore } from '@/stores/plugin-store';
import type { InstalledPlugin } from '@/lib/plugin-types';
import { endKeyHold, GO_TO_LETTERS, GO_TO_MS, pluginKeyRecords, setKeyCondition, setKeyState, setKeyStateCheck } from '@/lps/plugin-keys';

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
  setKeyState('message-open', false);
  setKeyState('rows-selected', false);
  setKeyStateCheck('rows-selected', null);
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

  it('joins the vendor context of the loader with ours for a single key, and passes it alone for a key with a modifier', () => {
    const installed = { id: 'hello', name: 'Hello', enabled: true, permissions: ['ui:keyboard'] } as unknown as InstalledPlugin;
    const plugin = instance('hello');
    disposers.push(registerShortcuts(plugin, [{ id: 'hi', keys: 'l', label: 'Hello' }, { id: 'new', keys: 'Alt+N', label: 'New note' }], installed));

    press('l');
    press('n', { altKey: true });

    expect(plugin.invokeHook.mock.calls[0][1]).toEqual([
      { view: expect.any(String), layerOpen: false, path: window.location.pathname, selectedEmailIds: [], openEmailId: null },
    ]);
    expect(plugin.invokeHook.mock.calls[1][1]).toEqual([{ view: expect.any(String) }]);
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

describe('the second key of g then a letter', () => {
  const key = (k: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(e);

    return e;
  };
  const later = () => new Promise((r) => setTimeout(r, 0));
  let plugin: ReturnType<typeof instance>;

  beforeEach(() => {
    plugin = instance('go');
    disposers.push(registerShortcuts(plugin, [{ id: 'next', keys: 'n', label: 'Next' }, { id: 'up', keys: 'u', label: 'Up' }]));
    useSettingsStore.setState({ interfaceLayout: 'mountain-view' });
  });
  afterEach(async () => {
    useSettingsStore.setState({ interfaceLayout: 'default' });
    vi.useRealTimers();
    key('x');
    await later();
  });

  it('stays with the app after g, once', async () => {
    key('g');
    expect(key('n').defaultPrevented).toBe(false);
    expect(plugin.invokeHook).not.toHaveBeenCalled();

    await later();
    expect(key('n').defaultPrevented).toBe(true);
  });

  it('is the plugin\'s when another key came between, when the letter is none of the vendor\'s, or with Shift', async () => {
    key('g');
    key('x');
    await later();
    expect(key('n').defaultPrevented).toBe(true);

    key('g');
    expect(key('u').defaultPrevented).toBe(true);
    await later();

    key('g', { shiftKey: true });
    expect(key('n').defaultPrevented).toBe(true);
  });

  it('stays with the app until 1.5 seconds after g, and is the plugin\'s after', () => {
    vi.useFakeTimers();
    key('g');
    vi.advanceTimersByTime(1499);
    expect(key('n').defaultPrevented).toBe(false);

    key('g');
    vi.advanceTimersByTime(1501);
    expect(key('n').defaultPrevented).toBe(true);
  });

  it('does not count a g typed in a text field, with Ctrl, Alt or the command key, or in another layout', async () => {
    const field = document.createElement('input');
    document.body.appendChild(field);

    key('g', {}, field);
    expect(key('n').defaultPrevented).toBe(true);
    for (const modifier of ['ctrlKey', 'altKey', 'metaKey']) {
      await later();
      key('g', { [modifier]: true });
      expect(key('n').defaultPrevented).toBe(true);
    }
    await later();
    useSettingsStore.setState({ interfaceLayout: 'default' });
    key('g');
    expect(key('n').defaultPrevented).toBe(true);
  });

  it('counts a g with Caps Lock on, in another keyboard layout, and held: the wait starts again', () => {
    key('G');
    expect(key('n').defaultPrevented).toBe(false);
    key('п', { code: 'KeyG' });
    expect(key('n').defaultPrevented).toBe(false);

    vi.useFakeTimers();
    key('g');
    vi.advanceTimersByTime(700);
    key('g', { repeat: true });
    vi.advanceTimersByTime(900);
    expect(key('n').defaultPrevented).toBe(false);
  });

  it('ends the wait with Shift, as the vendor does, and not with Ctrl or a key in a text field', async () => {
    const field = document.createElement('input');
    document.body.appendChild(field);

    key('g');
    key('Shift', { shiftKey: true });
    await later();
    expect(key('n').defaultPrevented).toBe(true);

    await later();
    key('g');
    key('Control', { ctrlKey: true });
    key('x', {}, field);
    await later();
    expect(key('n').defaultPrevented).toBe(false);
  });

  it('keeps a new g when the key before it has not ended the old wait yet', async () => {
    key('g');
    key('i');
    key('g');
    await later();

    expect(key('n').defaultPrevented).toBe(false);
  });

  it('copies the vendor\'s letters and wait', () => {
    const source = readFileSync(path.resolve(__dirname, '../../hooks/use-keyboard-shortcuts.ts'), 'utf8');

    expect(source).toContain(`const GO_TO_SEQUENCE_MS = ${GO_TO_MS};`);
    expect(source.match(/const GO_TO_KEYS: Record<string, GoToMailboxTarget> = \{([^}]*)\}/)?.[1].match(/\b[a-z](?=:)/g)).toEqual([...GO_TO_LETTERS]);
  });
});

describe('a key declared as g then a letter', () => {
  let plugin: ReturnType<typeof instance>;
  const key = (k: string, init: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
    document.body.dispatchEvent(e);

    return e;
  };
  const later = () => new Promise((r) => setTimeout(r, 0));
  const hooks = () => plugin.invokeHook.mock.calls.map((c: unknown[]) => c[0]);

  beforeEach(() => {
    plugin = instance('seq');
    setKeyCondition('seq', 'tag', 'message-open');
    disposers.push(registerShortcuts(plugin, [{ id: 'tag', keys: 't', label: 'Tag' }, { id: 'tagSearch', keys: 'g t', label: 'Tag search' }]));
    useSettingsStore.setState({ interfaceLayout: 'mountain-view' });
  });
  afterEach(async () => {
    useSettingsStore.setState({ interfaceLayout: 'default' });
    setKeyState('message-open', false);
    vi.useRealTimers();
    endKeyHold();
    key('x');
    await later();
  });

  it('is accepted as a key without a modifier, and other spellings are not', () => {
    expect(record('seq', 'tagSearch')).toMatchObject({ single: true, refused: null });

    const other = instance('seq2');
    disposers.push(registerShortcuts(other, [{ id: 'a', keys: 'g tt', label: 'A' }, { id: 'b', keys: 'h t', label: 'B' }, { id: 'c', keys: 'g 1', label: 'C' }]));
    expect(pluginKeyRecords().filter((r) => r.pluginId === 'seq2').map((r) => r.refused)).toEqual(['not-allowed', 'not-allowed', 'not-allowed']);
  });

  it('fires on the letter after g, takes the key from the app, and gets the context', async () => {
    key('g');
    const second = key('t');
    await later();

    expect(second.defaultPrevented).toBe(true);
    expect(hooks()).toEqual(['shortcut:tagSearch']);
    expect(plugin.invokeHook.mock.calls[0][1]).toEqual([expect.objectContaining({ layerOpen: false, path: expect.any(String) })]);
  });

  it('does not fire on the letter alone, with Shift, after another key, or after the wait', async () => {
    key('t');
    key('g');
    key('t', { shiftKey: true });
    await later();
    key('g');
    key('x');
    await later();
    key('t');
    expect(hooks()).toEqual([]);

    vi.useFakeTimers();
    key('g');
    vi.advanceTimersByTime(1501);
    key('t');
    expect(hooks()).toEqual([]);
  });

  it('wins over the plain key on the same letter, which keeps the letter without g', async () => {
    setKeyState('message-open', true);
    key('g');
    key('t');
    await later();
    expect(hooks()).toEqual(['shortcut:tagSearch']);

    endKeyHold();
    key('t');
    expect(hooks()).toEqual(['shortcut:tagSearch', 'shortcut:tag']);
  });

  it('holds the keys outside a field until the plugin\'s call arrives, for 1 second at most', async () => {
    setKeyState('message-open', true);
    const seen = vi.fn();
    window.addEventListener('keydown', seen);
    key('g');
    key('t');
    seen.mockClear();

    const held = key('e');
    expect(held.defaultPrevented).toBe(true);
    expect(seen).not.toHaveBeenCalled();
    expect(key('t').defaultPrevented).toBe(true);
    expect(hooks()).toEqual(['shortcut:tagSearch']);

    // In a field the key is typing, and a key with Ctrl is the browser's.
    const field = document.createElement('input');
    document.body.append(field);
    const typed = new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true });
    field.dispatchEvent(typed);
    expect(typed.defaultPrevented).toBe(false);
    expect(key('r', { ctrlKey: true }).defaultPrevented).toBe(false);
    field.remove();

    endKeyHold();
    seen.mockClear();
    expect(key('e').defaultPrevented).toBe(false);
    expect(seen).toHaveBeenCalledTimes(1);

    vi.useFakeTimers();
    key('g');
    key('t');
    vi.advanceTimersByTime(999);
    expect(key('e').defaultPrevented).toBe(true);
    vi.advanceTimersByTime(1);
    expect(key('e').defaultPrevented).toBe(false);
    window.removeEventListener('keydown', seen);
  });

  it('takes a letter of the vendor\'s own g then a letter when a plugin declares it', async () => {
    const other = instance('seq3');
    disposers.push(registerShortcuts(other, [{ id: 'all', keys: 'g a', label: 'All' }]));

    key('g');
    const second = key('a');
    await later();
    endKeyHold();

    expect(second.defaultPrevented).toBe(true);
    expect(other.invokeHook.mock.calls.map((c: unknown[]) => c[0])).toEqual(['shortcut:all']);

    // The other letters of the vendor stay with the app.
    key('g');
    expect(key('i').defaultPrevented).toBe(false);
  });

  it('does nothing outside the layout with the search bar on top, and with single keys switched off', async () => {
    useSettingsStore.setState({ interfaceLayout: 'default' });
    key('g');
    key('t');
    await later();
    useSettingsStore.setState({ interfaceLayout: 'mountain-view', singleKeyShortcuts: false });
    key('g');
    key('t');
    await later();
    useSettingsStore.setState({ singleKeyShortcuts: true });

    expect(hooks()).toEqual([]);
  });
});

describe('a condition on a plugin key', () => {
  it('leaves the key to the app outside its state and takes it inside', () => {
    const plugin = instance('cond');
    setKeyCondition('cond', 'down', 'message-open');
    disposers.push(registerShortcuts(plugin, [{ id: 'down', keys: 'j', label: 'Down' }]));

    const outside = press('j');

    expect(plugin.invokeHook).not.toHaveBeenCalled();
    expect(outside.defaultPrevented).toBe(false);
    expect(record('cond', 'down')?.condition).toBe('message-open');

    setKeyState('message-open', true);
    const inside = press('j');

    expect(plugin.invokeHook).toHaveBeenCalledTimes(1);
    expect(inside.defaultPrevented).toBe(true);
  });

  it('takes a key with a list of states while one of them holds', () => {
    const plugin = instance('cond');
    setKeyCondition('cond', 'tag', ['message-open', 'rows-selected']);
    disposers.push(registerShortcuts(plugin, [{ id: 'tag', keys: 't', label: 'Tag' }]));

    expect(press('t').defaultPrevented).toBe(false);
    expect(record('cond', 'tag')?.condition).toEqual(['message-open', 'rows-selected']);

    setKeyState('rows-selected', true);
    expect(press('t').defaultPrevented).toBe(true);

    setKeyState('rows-selected', false);
    setKeyState('message-open', true);
    expect(press('t').defaultPrevented).toBe(true);
    expect(plugin.invokeHook).toHaveBeenCalledTimes(2);
  });

  it('asks a state with a check at each key press', () => {
    const plugin = instance('cond');
    let ticked = false;
    setKeyCondition('cond', 'tag', ['rows-selected']);
    setKeyStateCheck('rows-selected', () => ticked);
    disposers.push(registerShortcuts(plugin, [{ id: 'tag', keys: 't', label: 'Tag' }]));

    expect(press('t').defaultPrevented).toBe(false);
    ticked = true;
    expect(press('t').defaultPrevented).toBe(true);
    ticked = false;
    expect(press('t').defaultPrevented).toBe(false);

    // Without the check the reported value counts again.
    setKeyStateCheck('rows-selected', null);
    setKeyState('rows-selected', true);
    expect(press('t').defaultPrevented).toBe(true);
  });

  it('refuses a list that is empty, repeats a state or names an unknown one', () => {
    expect(() => setKeyCondition('cond', 'down', [])).toThrow('empty or names a state twice');
    expect(() => setKeyCondition('cond', 'down', ['message-open', 'message-open'])).toThrow('empty or names a state twice');
    expect(() => setKeyCondition('cond', 'down', ['message-open', 'nowhere'])).toThrow('unknown state "nowhere"');
  });

  it('does not touch a key of the same plugin without a condition', () => {
    const plugin = instance('cond');
    setKeyCondition('cond', 'down', 'message-open');
    disposers.push(registerShortcuts(plugin, [{ id: 'down', keys: 'j', label: 'Down' }, { id: 'free', keys: 'n', label: 'Free' }]));

    expect(press('n').defaultPrevented).toBe(true);
    expect(plugin.invokeHook).toHaveBeenCalledWith('shortcut:free', expect.anything());
    expect(record('cond', 'free')?.condition).toBeNull();
  });

  it('refuses an unknown state and a key id that is not a string', () => {
    expect(() => setKeyCondition('cond', 'down', 'message-closed')).toThrow('unknown state "message-closed"');
    expect(() => setKeyCondition('cond', 'down', undefined)).toThrow('unknown state');
    expect(() => setKeyCondition('cond', 7, 'message-open')).toThrow('the key id must be a string');
    expect(() => setKeyCondition('cond', '', 'message-open')).toThrow('the key id must be a string');
  });

  it('ignores the condition of a refused key: the plugin that holds the key keeps it in every state', () => {
    const first = instance('first');
    const second = instance('second');
    setKeyCondition('second', 'b', 'message-open');
    disposers.push(registerShortcuts(first, [{ id: 'a', keys: 'j', label: 'A' }]));
    disposers.push(registerShortcuts(second, [{ id: 'b', keys: 'j', label: 'B' }]));

    expect(press('j').defaultPrevented).toBe(true);
    expect(first.invokeHook).toHaveBeenCalledTimes(1);
  });

  it('drops the condition when the plugin unloads', () => {
    setKeyCondition('cond', 'down', 'message-open');
    registerShortcuts(instance('cond'), [{ id: 'down', keys: 'j', label: 'Down' }])();
    const again = instance('cond');
    disposers.push(registerShortcuts(again, [{ id: 'down', keys: 'j', label: 'Down' }]));

    expect(record('cond', 'down')?.condition).toBeNull();
    expect(press('j').defaultPrevented).toBe(true);
  });

  it('keeps a condition set before the old load is disposed', () => {
    const dispose = registerShortcuts(instance('cond'), [{ id: 'down', keys: 'j', label: 'Down' }]);
    setKeyCondition('cond', 'other', 'message-open');
    dispose();
    disposers.push(registerShortcuts(instance('cond'), [{ id: 'other', keys: 'j', label: 'Down' }]));

    expect(record('cond', 'other')?.condition).toBe('message-open');
    expect(press('j').defaultPrevented).toBe(false);
  });

  it('sets the condition on a key that is already registered', () => {
    const plugin = instance('cond');
    disposers.push(registerShortcuts(plugin, [{ id: 'down', keys: 'j', label: 'Down' }]));
    setKeyCondition('cond', 'down', 'message-open');

    expect(press('j').defaultPrevented).toBe(false);
  });

  it('warns once about a condition whose key id the plugin did not register', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    setKeyCondition('cond', 'renamed', 'message-open');
    disposers.push(registerShortcuts(instance('cond'), [{ id: 'down', keys: 'j', label: 'Down' }]));

    press('j');
    press('j');

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('cond:renamed');
    warn.mockRestore();
  });

  it('passes over a single key with a condition while single keys are off', () => {
    const plugin = instance('cond');
    setKeyCondition('cond', 'down', 'message-open');
    disposers.push(registerShortcuts(plugin, [{ id: 'down', keys: 'j', label: 'Down' }]));
    setKeyState('message-open', true);
    setSwitch(false);

    expect(press('j').defaultPrevented).toBe(false);
  });
});

describe('a key declared as * then a letter', () => {
  let plugin: ReturnType<typeof instance>;
  const key = (k: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(e);

    return e;
  };
  // A US keyboard types `*` with Shift.
  const star = (init: KeyboardEventInit = {}) => key('*', { shiftKey: true, ...init });
  const later = () => new Promise((r) => setTimeout(r, 0));
  const hooks = () => plugin.invokeHook.mock.calls.map((c: unknown[]) => c[0]);

  beforeEach(() => {
    plugin = instance('star');
    disposers.push(registerShortcuts(plugin, [
      { id: 'unread', keys: 'u', label: 'Refresh' }, { id: 'selectUnread', keys: '* u', label: 'Select unread' },
      { id: 'selectAll', keys: '* a', label: 'Select all' }, { id: 'allMail', keys: 'g a', label: 'All mail' },
    ]));
  });
  afterEach(async () => {
    useSettingsStore.setState({ interfaceLayout: 'default' });
    vi.useRealTimers();
    endKeyHold();
    key('x');
    await later();
  });

  it('is accepted as a key without a modifier, and other spellings are not', () => {
    expect(record('star', 'selectUnread')).toMatchObject({ single: true, refused: null });

    const other = instance('star2');
    disposers.push(registerShortcuts(other, [{ id: 'a', keys: '* 1', label: 'A' }, { id: 'b', keys: '* aa', label: 'B' }, { id: 'c', keys: '# a', label: 'C' }]));
    expect(pluginKeyRecords().filter((r) => r.pluginId === 'star2').map((r) => r.refused)).toEqual(['not-allowed', 'not-allowed', 'not-allowed']);
  });

  it('fires on the letter after *, in every layout, takes the key from the app and from the plain key on the same letter', async () => {
    star();
    const second = key('u');
    await later();

    expect(second.defaultPrevented).toBe(true);
    expect(hooks()).toEqual(['shortcut:selectUnread']);

    endKeyHold();
    key('u');
    expect(hooks()).toEqual(['shortcut:selectUnread', 'shortcut:unread']);
  });

  it('keeps g then a letter and * then the same letter apart', async () => {
    useSettingsStore.setState({ interfaceLayout: 'mountain-view' });
    star();
    key('a');
    await later();
    endKeyHold();
    key('g');
    key('a');
    await later();

    expect(hooks()).toEqual(['shortcut:selectAll', 'shortcut:allMail']);
  });

  it('fires with Shift still down at the letter, and takes that key from the app', async () => {
    star();
    const second = key('A', { shiftKey: true });
    await later();

    expect(second.defaultPrevented).toBe(true);
    expect(hooks()).toEqual(['shortcut:selectAll']);
  });

  it('does not fire after another key, after the wait, or from a text field', async () => {
    star();
    key('x');
    await later();
    key('a');

    const field = document.createElement('input');
    document.body.appendChild(field);
    key('*', { shiftKey: true }, field);
    key('a');
    field.remove();
    expect(hooks()).toEqual([]);

    vi.useFakeTimers();
    star();
    vi.advanceTimersByTime(1501);
    key('a');
    expect(hooks()).toEqual([]);
  });

  it('a held * goes on waiting, and the wait does not start while single keys are switched off', async () => {
    star();
    star({ repeat: true });
    key('a');
    await later();
    expect(hooks()).toEqual(['shortcut:selectAll']);

    endKeyHold();
    plugin.invokeHook.mockClear();
    useSettingsStore.setState({ singleKeyShortcuts: false });
    star();
    key('a');
    useSettingsStore.setState({ singleKeyShortcuts: true });
    expect(hooks()).toEqual([]);
  });
});
