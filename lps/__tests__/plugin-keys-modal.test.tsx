import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { SandboxInstance } from '@/lib/plugin-sandbox/host-bridge';
import type { InstalledPlugin } from '@/lib/plugin-types';

vi.mock('@/i18n/navigation', () => ({ usePathname: () => '/' }));
vi.mock('@/components/pro/pro-interface-redirect', () => ({ useProInterfaceActive: () => false }));
vi.mock('@/components/tour/tour-provider', () => ({ useTour: () => ({ startTour: vi.fn() }) }));

const { KeyboardShortcutsModal } = await import('@/components/keyboard-shortcuts-modal');
const { registerShortcuts } = await import('@/lib/plugin-sandbox/shortcuts');
const { usePluginStore } = await import('@/stores/plugin-store');

describe('the shortcuts help with a plugin key', () => {
  it('draws the section "Plugins" with the help\'s own row', () => {
    usePluginStore.setState({ plugins: [{ id: 'modal-a', name: 'Alpha', enabled: true, permissions: [] }] as unknown as InstalledPlugin[] });
    const instance = { pluginId: 'modal-a', invokeHook: vi.fn(async () => undefined) } as unknown as SandboxInstance;
    const dispose = registerShortcuts(instance, [{ id: 'hi', keys: 'Alt+Q', label: 'Hello' }]);

    try {
      render(<KeyboardShortcutsModal isOpen onClose={() => {}} />);

      expect(screen.getByRole('heading', { name: 'Plugins' })).toBeInTheDocument();
      expect(screen.getByText('Hello (Alpha)')).toBeInTheDocument();
      expect(screen.getByTestId('plugin-keys-help').querySelector('kbd')?.textContent).toMatch(/Q$/);
    } finally {
      dispose();
      usePluginStore.setState({ plugins: [] });
    }
  });
});
