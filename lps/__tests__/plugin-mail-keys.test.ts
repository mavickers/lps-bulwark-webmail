import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';

const dir = path.resolve(__dirname, '../plugins/lps-mail-keys');
const req = createRequire(import.meta.url);
const manifest = req(path.join(dir, 'manifest.json'));
const plugin = req(path.join(dir, 'index.js'));

const refreshMail = vi.fn();
const error = vi.fn();
const context = (over: Record<string, unknown> = {}) => ({ layerOpen: false, path: '/', selectedEmailIds: [], openEmailId: null, ...over });
const press = (ctx: unknown) => plugin.shortcuts.refresh.handler(ctx);
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  refreshMail.mockReset().mockResolvedValue(undefined);
  error.mockReset();
  plugin.activate({ lps: { refreshMail }, toast: { error } });
});

describe('plugin lps-mail-keys', () => {
  it('declares its id, permissions and key', () => {
    expect(manifest.id).toBe('lps-mail-keys');
    expect(manifest.permissions).toEqual(['ui:keyboard', 'email:read']);
    expect(Object.keys(plugin.shortcuts)).toEqual(['refresh']);
    expect(plugin.shortcuts.refresh.keys).toBe('u');
  });

  it.each(['/', '/mail', '/mail/folder/inbox', '/en', '/en/', '/en/mail', '/zh-TW/mail/message/x'])('refreshes on %s', async (p) => {
    press(context({ path: p }));
    await settle();

    expect(refreshMail).toHaveBeenCalledTimes(1);
  });

  it.each(['/calendar', '/en/calendar', '/settings', '/mailbox', '/en/tasks', '/files/x'])('does nothing on %s', (p) => {
    press(context({ path: p }));

    expect(refreshMail).not.toHaveBeenCalled();
  });

  it('does nothing without a context or with a layer open', () => {
    press(undefined);
    press(context({ layerOpen: true }));

    expect(refreshMail).not.toHaveBeenCalled();
  });

  it('shows an error notice when the refresh fails', async () => {
    refreshMail.mockRejectedValue(new Error('offline'));
    press(context());
    await settle();

    expect(error).toHaveBeenCalledTimes(1);
  });
});
