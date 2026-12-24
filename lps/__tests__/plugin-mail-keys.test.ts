import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';

const dir = path.resolve(__dirname, '../plugins/lps-mail-keys');
const req = createRequire(import.meta.url);
const manifest = req(path.join(dir, 'manifest.json'));
const plugin = req(path.join(dir, 'index.js'));

const refreshMail = vi.fn();
const closeMessage = vi.fn();
const setKeyCondition = vi.fn();
const stepConversation = vi.fn();
const stepMailList = vi.fn();
const openTagMenu = vi.fn();
const openComposeWindow = vi.fn();
const startTagSearch = vi.fn();
const selectRows = vi.fn();
const goToAllMail = vi.fn();
const error = vi.fn();
const lps = { closeMessage, goToAllMail, openComposeWindow, openTagMenu, selectRows, startTagSearch, refreshMail, setKeyCondition, stepConversation, stepMailList };
const context = (over: Record<string, unknown> = {}) => ({ layerOpen: false, path: '/', selectedEmailIds: [], openEmailId: null, ...over });
const press = (ctx: unknown) => plugin.shortcuts.refresh.handler(ctx);
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  refreshMail.mockReset().mockResolvedValue(undefined);
  closeMessage.mockReset().mockResolvedValue(false);
  setKeyCondition.mockReset().mockResolvedValue(undefined);
  stepConversation.mockReset().mockResolvedValue(undefined);
  stepMailList.mockReset().mockResolvedValue(undefined);
  openTagMenu.mockReset().mockResolvedValue(true);
  openComposeWindow.mockReset().mockResolvedValue(true);
  startTagSearch.mockReset().mockResolvedValue(true);
  selectRows.mockReset().mockResolvedValue(true);
  goToAllMail.mockReset().mockResolvedValue(true);
  error.mockReset();
  plugin.activate({ lps, toast: { error } });
});

describe('plugin lps-mail-keys', () => {
  it('declares its id, permissions and key', () => {
    expect(manifest.id).toBe('lps-mail-keys');
    expect(manifest.permissions).toEqual(['ui:keyboard', 'email:read']);
    expect(Object.fromEntries(Object.entries(plugin.shortcuts).map(([id, sc]) => [id, (sc as { keys: string }).keys]))).toEqual({
      refresh: 'u', conversationNext: 'n', conversationPrevious: 'p', listNext: 'j', listPrevious: 'k', composeWindow: 'Shift+C', allMail: 'g a', tagSearch: 'g t',
      selectAll: '* a', selectNone: '* n', selectRead: '* r', selectUnread: '* u', selectStarred: '* s', selectUnstarred: '* t', tagMenu: 't',
    });
  });

  it('limits j and k to the state message-open, t to it and to rows-selected, and no other key', () => {
    expect(setKeyCondition.mock.calls).toEqual([['listNext', 'message-open'], ['listPrevious', 'message-open'], ['tagMenu', ['message-open', 'rows-selected']]]);
    for (const [keyId] of setKeyCondition.mock.calls) expect(plugin.shortcuts[keyId]).toBeDefined();
  });

  it('does not start when the host refuses a condition', async () => {
    setKeyCondition.mockRejectedValue(new Error('unknown state'));

    await expect(plugin.activate({ lps, toast: { error } })).rejects.toThrow('unknown state');
  });

  it.each([
    ['conversationNext', stepConversation, 'next'],
    ['conversationPrevious', stepConversation, 'previous'],
    ['listNext', stepMailList, 'next'],
    ['listPrevious', stepMailList, 'previous'],
  ] as const)('%s makes its call on Mail only, and not under a layer', async (id, call, direction) => {
    plugin.shortcuts[id].handler(context({ path: '/calendar' }));
    plugin.shortcuts[id].handler(context({ layerOpen: true }));
    plugin.shortcuts[id].handler(undefined);
    expect(call).not.toHaveBeenCalled();

    call.mockRejectedValueOnce(new Error('no session'));
    plugin.shortcuts[id].handler(context());
    await settle();

    expect(call.mock.calls).toEqual([[direction]]);
    expect(error).not.toHaveBeenCalled();
  });

  it('t opens the tag menu on Mail only, and not under a layer', async () => {
    plugin.shortcuts.tagMenu.handler(context({ path: '/calendar' }));
    plugin.shortcuts.tagMenu.handler(context({ layerOpen: true }));
    plugin.shortcuts.tagMenu.handler(undefined);
    expect(openTagMenu).not.toHaveBeenCalled();

    openTagMenu.mockRejectedValueOnce(new Error('no session'));
    plugin.shortcuts.tagMenu.handler(context());
    await settle();

    expect(openTagMenu.mock.calls).toEqual([[]]);
    expect(error).not.toHaveBeenCalled();
  });

  it('Shift+C opens the compose window on Mail only, and not under a layer', async () => {
    plugin.shortcuts.composeWindow.handler(context({ path: '/calendar' }));
    plugin.shortcuts.composeWindow.handler(context({ layerOpen: true }));
    plugin.shortcuts.composeWindow.handler(undefined);
    expect(openComposeWindow).not.toHaveBeenCalled();

    plugin.shortcuts.composeWindow.handler(context());
    await settle();

    expect(openComposeWindow.mock.calls).toEqual([[]]);
    expect(error).not.toHaveBeenCalled();
  });

  it('g then a lists every message on Mail only, and not under a layer', async () => {
    plugin.shortcuts.allMail.handler(context({ path: '/calendar' }));
    plugin.shortcuts.allMail.handler(context({ layerOpen: true }));
    expect(goToAllMail).not.toHaveBeenCalled();

    plugin.shortcuts.allMail.handler(context());
    await settle();

    expect(goToAllMail.mock.calls).toEqual([[]]);
  });

  it.each([
    ['selectAll', 'all'], ['selectNone', 'none'], ['selectRead', 'read'], ['selectUnread', 'unread'], ['selectStarred', 'starred'], ['selectUnstarred', 'unstarred'],
  ])('%s ticks the rows of the rule "%s" on Mail only, and not under a layer', async (keyId, rule) => {
    plugin.shortcuts[keyId].handler(context({ path: '/calendar' }));
    plugin.shortcuts[keyId].handler(context({ layerOpen: true }));
    expect(selectRows).not.toHaveBeenCalled();

    selectRows.mockRejectedValueOnce(new Error('no session'));
    plugin.shortcuts[keyId].handler(context());
    await settle();

    expect(selectRows.mock.calls).toEqual([[rule]]);
    expect(error).not.toHaveBeenCalled();
  });

  it('g then t starts the tag search on Mail only, and not under a layer', async () => {
    plugin.shortcuts.tagSearch.handler(context({ path: '/calendar' }));
    plugin.shortcuts.tagSearch.handler(context({ layerOpen: true }));
    plugin.shortcuts.tagSearch.handler(undefined);
    expect(startTagSearch).not.toHaveBeenCalled();

    startTagSearch.mockRejectedValueOnce(new Error('no session'));
    plugin.shortcuts.tagSearch.handler(context());
    await settle();

    expect(startTagSearch.mock.calls).toEqual([[]]);
    expect(error).not.toHaveBeenCalled();
  });

  it('Shift+C shows an error notice when no window opened', async () => {
    openComposeWindow.mockResolvedValue(false);
    plugin.shortcuts.composeWindow.handler(context());
    await settle();

    expect(error).toHaveBeenCalledTimes(1);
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

  it('with a message open, u goes back to the list and does not refresh', async () => {
    closeMessage.mockResolvedValue(true);
    press(context());
    await settle();

    expect(closeMessage).toHaveBeenCalledTimes(1);
    expect(refreshMail).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('shows an error notice when the refresh fails', async () => {
    refreshMail.mockRejectedValue(new Error('offline'));
    press(context());
    await settle();

    expect(error).toHaveBeenCalledTimes(1);
  });
});
