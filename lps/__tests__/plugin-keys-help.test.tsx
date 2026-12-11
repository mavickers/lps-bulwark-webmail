import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerShortcuts } from '@/lib/plugin-sandbox/shortcuts';
import type { SandboxInstance } from '@/lib/plugin-sandbox/host-bridge';
import type { InstalledPlugin } from '@/lib/plugin-types';
import { DEFAULT_POLICY } from '@/lib/admin/types';
import { usePluginStore } from '@/stores/plugin-store';
import { usePolicyStore } from '@/stores/policy-store';
import { useSettingsStore } from '@/stores/settings-store';
import { PluginKeysHelp } from '@/lps/plugin-keys-help';

function instance(pluginId: string) {
  return { pluginId, invokeHook: vi.fn(async () => undefined) } as unknown as SandboxInstance;
}

function plugin(id: string, name: string, enabled = true) {
  return { id, name, enabled } as unknown as InstalledPlugin;
}

function setSwitch(on: boolean) {
  usePolicyStore.setState({ policy: { ...DEFAULT_POLICY, features: { ...DEFAULT_POLICY.features, pluginSingleKeysEnabled: on } } });
}

function Row({ shortcutKey, description }: { shortcutKey: string; description: string }) {
  return <p>{`${shortcutKey} | ${description}`}</p>;
}

const disposers: Array<() => void> = [];

beforeEach(() => {
  setSwitch(true);
  useSettingsStore.setState({ singleKeyShortcuts: true });
  usePluginStore.setState({ plugins: [plugin('help-a', 'Alpha'), plugin('help-b', 'Beta'), plugin('help-off', 'Off', false)] });
});
afterEach(() => {
  while (disposers.length) disposers.pop()!();
});

describe('the "Plugins" section of the shortcuts help', () => {
  it('lists a working key, a refused key with its reason, and a key another plugin has', () => {
    disposers.push(registerShortcuts(instance('help-a'), [
      { id: 'hi', keys: 'l', label: 'Hello' },
      { id: 'esc', keys: 'Escape', label: 'Close' },
      { id: 'find', keys: 'Ctrl+F', label: 'Find' },
    ]));
    disposers.push(registerShortcuts(instance('help-b'), [{ id: 'same', keys: 'l', label: 'Same' }]));

    render(<PluginKeysHelp Row={Row} />);

    expect(screen.getByText('l | Hello (Alpha)')).toBeInTheDocument();
    expect(screen.getByText('Escape | Close (Alpha): not active, reserved for the app or the browser')).toBeInTheDocument();
    expect(screen.getByText('Ctrl+F | Find (Alpha): not active, needs Alt, Ctrl+Shift or Ctrl+Alt')).toBeInTheDocument();
    expect(screen.getByText('l | Same (Beta): not active, another plugin has this key')).toBeInTheDocument();
  });

  it('marks a single key as not active while the admin switch or the user setting is off, and leaves a key with a modifier alone', () => {
    disposers.push(registerShortcuts(instance('help-a'), [
      { id: 'hi', keys: 'l', label: 'Hello' },
      { id: 'new', keys: 'Alt+N', label: 'New' },
    ]));
    setSwitch(false);

    const first = render(<PluginKeysHelp Row={Row} />);

    expect(screen.getByText('l | Hello (Alpha): not active, single keys are turned off')).toBeInTheDocument();
    expect(screen.getByText('Alt+N | New (Alpha)')).toBeInTheDocument();
    first.unmount();

    setSwitch(true);
    useSettingsStore.setState({ singleKeyShortcuts: false });
    render(<PluginKeysHelp Row={Row} />);

    expect(screen.getByText('l | Hello (Alpha): not active, single keys are turned off')).toBeInTheDocument();
  });

  it('drops the keys of an unloaded plugin and of a plugin that is not enabled, and draws nothing when no row is left', () => {
    const dispose = registerShortcuts(instance('help-a'), [{ id: 'hi', keys: 'l', label: 'Hello' }]);
    disposers.push(registerShortcuts(instance('help-off'), [{ id: 'esc', keys: 'Escape', label: 'Close' }]));
    dispose();

    const { container } = render(<PluginKeysHelp Row={Row} />);

    expect(container).toBeEmptyDOMElement();
  });
});
