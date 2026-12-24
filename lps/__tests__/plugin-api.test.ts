import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstalledPlugin } from '@/lib/plugin-types';
import { useAuthStore } from '@/stores/auth-store';
import { useEmailStore } from '@/stores/email-store';
import { usePolicyStore } from '@/stores/policy-store';
import { DEFAULT_POLICY } from '@/lib/admin/types';

const refreshMailView = vi.fn(async () => undefined);
const openNewComposerWindow = vi.fn((_account?: string | null) => true);
vi.mock('@/lib/popout/open', () => ({ openNewComposerWindow: (account?: string | null) => openNewComposerWindow(account) }));
const composerPopoutsAvailable = vi.fn(() => true);
vi.mock('@/lib/popout/support', () => ({ composerPopoutsAvailable: () => composerPopoutsAvailable() }));
vi.mock('@/lib/manual-mail-refresh', () => ({ refreshMailView: (...a: unknown[]) => refreshMailView(...(a as [])) }));

import { LPS_PERMS, dispatchLps, registerMailReader, registerMailRefresh } from '@/lps/plugin-api';
import { pluginKeyRecords } from '@/lps/plugin-keys';
import { registerShortcuts } from '@/lib/plugin-sandbox/shortcuts';
import type { SandboxInstance } from '@/lib/plugin-sandbox/host-bridge';
import { dispatchApiCall, PERM_PER_METHOD } from '@/lib/plugin-sandbox/host-api';

function plugin(perms: string[]): InstalledPlugin {
  return {
    id: 'lps-mail-keys', name: 'Mail keys', version: '1.0.0', author: 'lps', description: '',
    type: 'hook', permissions: perms, grantedPermissions: perms, entrypoint: 'index.js',
    enabled: true, status: 'running', settings: {},
  };
}

const fakeClient = { id: 'client' };

// Page refreshes registered by a test; released after it, also when an assertion fails.
const registered: Array<() => void> = [];
function register(refresh: () => Promise<void>): () => void {
  const unregister = registerMailRefresh(refresh);
  registered.push(unregister);

  return unregister;
}

afterEach(() => {
  registered.splice(0).forEach((unregister) => unregister());
});

beforeEach(() => {
  refreshMailView.mockClear();
  useAuthStore.setState({ client: fakeClient as never });
  useEmailStore.setState({ error: null });
});

describe('lps plugin api, host half', () => {
  it('maps lps.refreshMail to email:read, and PERM_PER_METHOD has it', () => {
    expect(LPS_PERMS).toEqual({
      'lps.closeMessage': 'email:read', 'lps.goToAllMail': 'email:read', 'lps.openComposeWindow': 'ui:keyboard', 'lps.openTagMenu': 'email:read', 'lps.refreshMail': 'email:read', 'lps.selectRows': 'email:read', 'lps.setKeyCondition': 'ui:keyboard', 'lps.startTagSearch': 'ui:keyboard', 'lps.stepConversation': 'email:read', 'lps.stepMailList': 'email:read',
    });
    expect(PERM_PER_METHOD['lps.refreshMail']).toBe('email:read');
  });

  it('refreshes the mail view with the session client and returns nothing', async () => {
    await expect(dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', [])).resolves.toBeUndefined();
    expect(refreshMailView).toHaveBeenCalledWith(fakeClient);
  });

  it('rejects when the store records a new error during the refresh', async () => {
    refreshMailView.mockImplementationOnce(async () => { useEmailStore.setState({ error: 'Network down' }); });

    await expect(dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', [])).rejects.toThrow('Network down');
  });

  it('resolves when an error from before stays unchanged', async () => {
    useEmailStore.setState({ error: 'Old failure' });

    await expect(dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', [])).resolves.toBeUndefined();
  });

  it('rejects when the refresh replaces a stale error with a different one', async () => {
    useEmailStore.setState({ error: 'Old failure' });
    refreshMailView.mockImplementationOnce(async () => { useEmailStore.setState({ error: 'Network down' }); });

    await expect(dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', [])).rejects.toThrow('Network down');
  });

  it('uses the refresh the Mail page registered, until it unregisters', async () => {
    const page = vi.fn(async () => undefined);
    const unregister = register(page);

    await dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', []);
    expect(page).toHaveBeenCalledTimes(1);
    expect(refreshMailView).not.toHaveBeenCalled();

    unregister();
    await dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', []);
    expect(page).toHaveBeenCalledTimes(1);
    expect(refreshMailView).toHaveBeenCalledTimes(1);
  });

  it('keeps a newer page refresh when an older one unregisters', async () => {
    const older = vi.fn(async () => undefined);
    const newer = vi.fn(async () => undefined);
    const unregisterOlder = register(older);
    register(newer);

    unregisterOlder();
    await dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', []);
    expect(newer).toHaveBeenCalledTimes(1);
    expect(older).not.toHaveBeenCalled();
  });

  it('rejects when the page refresh records a new error', async () => {
    register(async () => { useEmailStore.setState({ error: 'Network down' }); });

    await expect(dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', [])).rejects.toThrow('Network down');
  });

  it('rejects when there is no session', async () => {
    useAuthStore.setState({ client: null });

    await expect(dispatchApiCall(plugin(['email:read']), 'lps.refreshMail', [])).rejects.toThrow('lps.refreshMail: no active session');
    expect(refreshMailView).not.toHaveBeenCalled();
  });

  it('refuses a plugin without email:read', async () => {
    await expect(dispatchApiCall(plugin(['ui:keyboard']), 'lps.refreshMail', [])).rejects.toThrow('lacks permission "email:read"');
    expect(refreshMailView).not.toHaveBeenCalled();
  });

  it('answers an unknown lps method as the vendor does', async () => {
    await expect(dispatchApiCall(plugin(['email:read']), 'lps.nothing', [])).rejects.toThrow('Unknown API method "lps.nothing"');
    await expect(dispatchLps({ id: 'p' }, 'lps.nothing', [])).rejects.toThrow('Unknown API method "lps.nothing"');
  });
});

const all = ['ui:keyboard', 'email:read'];
const call = (method: string, ...args: unknown[]) => dispatchApiCall(plugin(all), method, args);

describe('lps.openComposeWindow', () => {
  beforeEach(() => {
    openNewComposerWindow.mockReset().mockReturnValue(true);
    composerPopoutsAvailable.mockReset().mockReturnValue(true);
    useAuthStore.setState({ activeAccountId: 'acct-1' });
  });

  it('opens a new composer window for the active account and answers true', async () => {
    await expect(call('lps.openComposeWindow')).resolves.toBe(true);
    expect(openNewComposerWindow.mock.calls).toEqual([['acct-1']]);
  });

  it('answers false when a pop-up blocker refused the window', async () => {
    openNewComposerWindow.mockReturnValue(false);

    await expect(call('lps.openComposeWindow')).resolves.toBe(false);
  });

  it('opens nothing where the app offers no composer window', async () => {
    composerPopoutsAvailable.mockReturnValue(false);

    await expect(call('lps.openComposeWindow')).resolves.toBe(false);
    expect(openNewComposerWindow).not.toHaveBeenCalled();
  });

  it('needs the permission ui:keyboard', async () => {
    await expect(dispatchApiCall(plugin(['email:read']), 'lps.openComposeWindow', [])).rejects.toThrow();
    expect(openNewComposerWindow).not.toHaveBeenCalled();
  });
});

describe('lps.startTagSearch', () => {
  it('answers false when the page has no search box, and needs the permission ui:keyboard', async () => {
    await expect(call('lps.startTagSearch')).resolves.toBe(false);
    await expect(dispatchApiCall(plugin(['email:read']), 'lps.startTagSearch', [])).rejects.toThrow();
  });

  it('leaves tag: in the search box', async () => {
    const field = document.createElement('input');
    field.setAttribute('data-search-input', '');
    document.body.append(field);

    await expect(call('lps.startTagSearch')).resolves.toBe(true);
    expect(field.value).toBe('tag:');
    expect(document.activeElement).toBe(field);

    field.remove();
  });
});

describe('lps.setKeyCondition', () => {
  it('records the condition under the calling plugin', async () => {
    await call('lps.setKeyCondition', 'listNext', 'message-open');
    const dispose = registerShortcuts({ pluginId: 'lps-mail-keys', invokeHook: vi.fn() } as unknown as SandboxInstance, [{ id: 'listNext', keys: 'j', label: 'x' }]);

    expect(pluginKeyRecords().find((r) => r.shortcutId === 'listNext')).toMatchObject({ pluginId: 'lps-mail-keys', condition: 'message-open' });
    dispose();
  });

  it('rejects an unknown state, and a plugin without ui:keyboard', async () => {
    await expect(call('lps.setKeyCondition', 'listNext', 'anything')).rejects.toThrow('unknown state "anything"');
    await expect(dispatchApiCall(plugin(['email:read']), 'lps.setKeyCondition', ['listNext', 'message-open'])).rejects.toThrow('lacks permission "ui:keyboard"');
  });
});

describe('lps.stepMailList', () => {
  const step = vi.fn();
  const open = vi.fn(async () => undefined);
  const close = vi.fn();
  let unregister: (() => void) | null = null;

  beforeEach(() => {
    step.mockReset().mockImplementation((d: 1 | -1) => ({ id: d === 1 ? 'below' : 'above' }));
    open.mockClear();
    useEmailStore.setState({
      selectedEmail: { id: 'here' } as never,
      listRows: [{ key: 'above', members: [] }, { key: 'newest', members: ['here', 'older'] }, { key: 'below', members: [] }] as never,
    });
  });
  afterEach(() => {
    unregister?.();
    unregister = null;
    useEmailStore.setState({ selectedEmail: null, listRows: null });
  });

  it('opens the row the page\'s step returns, in the direction asked', async () => {
    unregister = registerMailReader(true, step, open, close);

    await call('lps.stepMailList', 'next');
    await call('lps.stepMailList', 'previous');

    expect(step.mock.calls).toEqual([[1], [-1]]);
    expect(open.mock.calls).toEqual([[{ id: 'below' }], [{ id: 'above' }]]);
  });

  // The vendor's step answers the open row itself at an end (lib/list-step.ts), by its key or by another message of it.
  it.each(['here', 'newest', 'older'])('stays at the end of the list, where the step answers %s of the open row', async (id) => {
    step.mockReturnValue({ id });
    unregister = registerMailReader(true, step, open, close);

    await call('lps.stepMailList', 'next');

    expect(step).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
  });

  it('stays when the step answers nothing', async () => {
    step.mockReturnValue(null);
    unregister = registerMailReader(true, step, open, close);

    await call('lps.stepMailList', 'next');

    expect(open).not.toHaveBeenCalled();
  });

  it('does nothing for an open message that has no row in the list', async () => {
    useEmailStore.setState({ selectedEmail: { id: 'from-search' } as never });
    unregister = registerMailReader(true, step, open, close);

    await call('lps.stepMailList', 'next');

    expect(step).not.toHaveBeenCalled();
  });

  it('steps by the message key when the list has no rows', async () => {
    useEmailStore.setState({ listRows: null });
    unregister = registerMailReader(true, step, open, close);

    await call('lps.stepMailList', 'next');
    step.mockReturnValue({ id: 'here' });
    await call('lps.stepMailList', 'next');

    expect(open.mock.calls).toEqual([[{ id: 'below' }]]);
  });

  it('does nothing while no message is shown, and after the page is gone', async () => {
    unregister = registerMailReader(false, step, open, close);
    await call('lps.stepMailList', 'next');
    unregister();
    unregister = registerMailReader(true, step, open, close);
    unregister();
    await call('lps.stepMailList', 'next');

    expect(step).not.toHaveBeenCalled();
  });

  it('lps.closeMessage runs what Escape does and answers true, only while a message is shown', async () => {
    close.mockClear();
    unregister = registerMailReader(true, step, open, close);
    await expect(call('lps.closeMessage')).resolves.toBe(true);
    expect(close).toHaveBeenCalledTimes(1);

    unregister();
    unregister = registerMailReader(false, step, open, close);
    await expect(call('lps.closeMessage')).resolves.toBe(false);
    unregister();
    await expect(call('lps.closeMessage')).resolves.toBe(false);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('refuses a direction that is not next or previous, and a plugin without email:read', async () => {
    await expect(call('lps.stepMailList', 'down')).rejects.toThrow('the direction must be "next" or "previous"');
    await expect(call('lps.stepConversation')).rejects.toThrow('the direction must be "next" or "previous"');
    await expect(dispatchApiCall(plugin(['ui:keyboard']), 'lps.stepMailList', ['next'])).rejects.toThrow('lacks permission "email:read"');
  });

  it('the registration is the key state message-open, and a newer page keeps it when an older one leaves', async () => {
    const j = { pluginId: 'lps-mail-keys', invokeHook: vi.fn(async () => undefined) } as unknown as SandboxInstance;
    const older = registerMailReader(true, step, open, close);
    unregister = registerMailReader(true, step, open, close);
    older();
    usePolicyStore.setState({ policy: { ...DEFAULT_POLICY, features: { ...DEFAULT_POLICY.features, pluginSingleKeysEnabled: true } } });
    await call('lps.setKeyCondition', 'listNext', 'message-open');
    const dispose = registerShortcuts(j, [{ id: 'listNext', keys: 'j', label: 'x' }]);
    const press = () => {
      const ev = new KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true });
      document.body.dispatchEvent(ev);

      return ev.defaultPrevented;
    };

    try {
      expect(press()).toBe(true);
      unregister();
      expect(press()).toBe(false);
    } finally {
      dispose();
      usePolicyStore.setState({ policy: DEFAULT_POLICY });
    }
  });
});

// The reader as the vendor draws it: two messages before the open one (the count button between them), the open message unfolded, one after.
function reader(html: string): HTMLElement {
  document.body.innerHTML = `<div id="list" tabindex="0"></div><div data-reader-scroll="">${html}</div>`;

  return document.querySelector<HTMLElement>('[data-reader-scroll]')!;
}
const card = (id: string) => `<button data-mv-conversation-card="" data-email-id="${id}">${id}</button>`;
const unfolded = (id: string) => `<div data-mv-conversation-expanded="" data-email-id="${id}" tabindex="-1"><div role="button" tabindex="0" data-mv-conversation-header="">${id}</div><iframe title="body"></iframe></div>`;
const more = '<div><button data-mv-conversation-more="">3</button></div>';
const openHeader = '<div data-mv-open-header=""><button id="sender">sender</button></div><div data-reader-body="" tabindex="-1" id="open-body"></div>';
const openFolded = (id: string) => `<div data-mv-open-folded="">${card(id)}</div>`;
const before = (html: string) => `<div data-mv-conversation-before="">${html}</div>`;
const after = (html: string) => `<div data-mv-conversation-after="">${html}</div>`;
const focused = () => {
  const el = document.activeElement as HTMLElement;
  if (el.matches('[data-mv-open-header]')) return 'open-header';
  if (el.matches('[data-mv-conversation-more]')) return 'more';
  if (el === document.body) return 'body';

  return `${el.matches('button') ? 'card' : 'header'}:${el.closest('[data-email-id]')?.getAttribute('data-email-id')}`;
};
const n = () => call('lps.stepConversation', 'next');
const p = () => call('lps.stepConversation', 'previous');
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('lps.openTagMenu', () => {
  const tick0 = tick;
  let leave: () => void = () => undefined;
  const show = (shown: boolean) => { leave = registerMailReader(shown, () => null, () => undefined, () => undefined); };
  const clicked = vi.fn();
  // jsdom lays nothing out: an element counts as displayed unless the test hides it as the toolbar does.
  let rects: { mockRestore(): void };
  const onClick = (e: MouseEvent) => clicked((e.target as HTMLElement).id);
  const toolbar = (inner: string) => { document.body.innerHTML = `<div>${inner}</div>`; };
  const item = (priority: number, button: string, style = '') => `<div data-overflow-item data-overflow-priority="${priority}" style="${style}">${button}</div>`;

  beforeEach(() => {
    clicked.mockReset();
    rects = vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
      return (this.closest('[style*="display: none"]') ? [] : [{}]) as unknown as DOMRectList;
    });
    document.body.addEventListener('click', onClick);
  });
  afterEach(() => {
    leave();
    rects.mockRestore();
    document.body.removeEventListener('click', onClick);
    document.body.replaceChildren();
  });

  it('clicks the tag button of the toolbar and answers true', async () => {
    toolbar(item(5, '<button id="move" aria-haspopup="menu"></button>') + item(6, '<button id="tag" aria-haspopup="menu"></button>') + item(7, '<button id="spam"></button>'));
    show(true);

    await expect(call('lps.openTagMenu')).resolves.toBe(true);
    expect(clicked.mock.calls).toEqual([['tag']]);
  });

  it('leaves an open tag menu open', async () => {
    toolbar(item(6, '<button id="tag" aria-haspopup="menu" aria-expanded="true"></button>'));
    show(true);

    await expect(call('lps.openTagMenu')).resolves.toBe(true);
    expect(clicked).not.toHaveBeenCalled();
  });

  describe('in the list', () => {
    const tagIcon = '<svg class="tabler-icon tabler-icon-tag"></svg>';
    const listButton = `<button id="list-tag" aria-haspopup="menu">${tagIcon}</button>`;
    const others = `<div role="row"><button id="hover" data-testid="hover-action-tag" aria-haspopup="menu">${tagIcon}</button></div>`
      + `<button id="more" aria-haspopup="menu"><svg class="tabler-icon tabler-icon-dots-vertical"></svg></button>`
      + `<button id="plain">${tagIcon}</button>`
      + item(6, `<button id="tag" aria-haspopup="menu">${tagIcon}</button>`);
    const list = (shown: boolean, cursor: (() => void) | null) => { leave = registerMailReader(shown, () => null, () => undefined, () => undefined, cursor); };
    const tick = (keys: string[]) => useEmailStore.setState({ selectedEmailKeys: new Set(keys) });

    afterEach(() => tick([]));

    it('clicks the tag button of the list toolbar while rows are ticked, and no other button with the icon', async () => {
      toolbar(others + listButton);
      list(false, () => undefined);
      tick(['a']);

      await expect(call('lps.openTagMenu')).resolves.toBe(true);
      expect(clicked.mock.calls).toEqual([['list-tag']]);
    });

    it('does nothing with no row ticked, with a composer open, or outside the layout with a list cursor', async () => {
      toolbar(others + listButton);
      list(false, () => undefined);
      await expect(call('lps.openTagMenu')).resolves.toBe(false);

      // The page hands no cursor function over while a composer is open and in the other layout.
      leave();
      list(false, null);
      tick(['a']);
      await expect(call('lps.openTagMenu')).resolves.toBe(false);

      leave();
      await expect(call('lps.openTagMenu')).resolves.toBe(false);
      expect(clicked).not.toHaveBeenCalled();
    });

    it('does nothing when the toolbar has no tag button, a disabled one, or the list is inert', async () => {
      list(false, () => undefined);
      tick(['a']);

      toolbar(others);
      await expect(call('lps.openTagMenu')).resolves.toBe(false);
      toolbar(`<button id="list-tag" aria-haspopup="menu" disabled>${tagIcon}</button>`);
      await expect(call('lps.openTagMenu')).resolves.toBe(false);
      toolbar(`<div inert>${listButton}</div>`);
      await expect(call('lps.openTagMenu')).resolves.toBe(false);
      // Behind an inline app the Mail card is not displayed.
      toolbar(`<div style="display: none">${listButton}</div>`);
      await expect(call('lps.openTagMenu')).resolves.toBe(false);
      // A tag button inside an open menu, and a button that only holds the icon deeper inside.
      toolbar(`<div role="menu">${listButton}</div><button id="deep" aria-haspopup="menu"><span>${tagIcon}</span></button>`);
      await expect(call('lps.openTagMenu')).resolves.toBe(false);
      expect(clicked).not.toHaveBeenCalled();
    });

    it('with a message open and rows ticked, clicks the reader button', async () => {
      toolbar(others + listButton);
      list(true, () => undefined);
      tick(['a']);

      await expect(call('lps.openTagMenu')).resolves.toBe(true);
      expect(clicked.mock.calls).toEqual([['tag']]);
    });

    it('the key state rows-selected follows the ticked rows at each key press', async () => {
      const keys = { pluginId: 'lps-mail-keys', invokeHook: vi.fn(async () => undefined) } as unknown as SandboxInstance;
      const press = () => {
        const e = new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true });
        document.body.dispatchEvent(e);

        return e.defaultPrevented;
      };
      usePolicyStore.setState({ policy: { ...DEFAULT_POLICY, features: { ...DEFAULT_POLICY.features, pluginSingleKeysEnabled: true } } });
      await call('lps.setKeyCondition', 'tagMenu', ['message-open', 'rows-selected']);
      const off = registerShortcuts(keys, [{ id: 'tagMenu', keys: 't', label: 'Tag' }]);
      list(false, () => undefined);

      try {
        expect(press()).toBe(false);
        tick(['a']);
        expect(press()).toBe(true);
        tick([]);
        expect(press()).toBe(false);
      } finally {
        off();
        usePolicyStore.setState({ policy: DEFAULT_POLICY });
      }
    });

    it('keeps the wait for the menu through the list\'s renders, and ends it when a shown message is closed', async () => {
      toolbar('<button id="row"></button>' + listButton);
      const button = document.getElementById('list-tag')!;
      button.addEventListener('click', () => button.setAttribute('aria-expanded', 'true'));
      list(false, () => undefined);
      tick(['a']);
      document.getElementById('row')!.focus();

      await call('lps.openTagMenu');
      await tick0();
      // The Mail page renders: it takes its hand-over back and gives a new one.
      leave();
      list(false, () => undefined);
      button.setAttribute('aria-expanded', 'false');
      await tick0();
      button.focus();

      expect(document.activeElement?.id).toBe('row');
    });

    it('ends the wait for the reader\'s menu when the shown message is closed', async () => {
      toolbar('<button id="row"></button>' + item(6, '<button id="tag" aria-haspopup="menu"></button>'));
      const button = document.getElementById('tag')!;
      button.addEventListener('click', () => button.setAttribute('aria-expanded', 'true'));
      list(true, () => undefined);
      document.getElementById('row')!.focus();

      await call('lps.openTagMenu');
      await tick0();
      leave();
      list(false, () => undefined);
      button.setAttribute('aria-expanded', 'false');
      await tick0();
      button.focus();

      expect(document.activeElement?.id).toBe('tag');
    });
  });

  describe('the focus when the menu opens', () => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));
    const page = '<button id="message"></button>' + item(6, '<button id="tag" aria-haspopup="menu" aria-expanded="false"></button>');
    // The vendor's menu: drawn on the body a moment after the click.
    const opens = (inner: string) => {
      const button = document.getElementById('tag')!;
      button.addEventListener('click', () => {
        button.setAttribute('aria-expanded', 'true');
        setTimeout(() => document.body.insertAdjacentHTML('beforeend', `<div id="menu" role="menu" tabindex="-1">${inner}</div>`), 0);
      });
    };

    it('goes to the menu itself, with no row highlighted', async () => {
      toolbar(page);
      show(true);
      opens('<button role="menuitemcheckbox" id="first"></button><button role="menuitemcheckbox"></button>');
      document.getElementById('message')!.focus();

      await call('lps.openTagMenu');
      expect(document.activeElement?.id).toBe('message');
      await tick();
      await frame();
      await frame();

      expect(document.activeElement?.id).toBe('menu');
      const rules = document.getElementById('lps-tag-menu')!.textContent!;
      expect(rules).toContain('[role="menu"] :is([role="menuitemcheckbox"]:not(:has([data-menu-label])), [data-testid="tag-picker-new"]):focus {');
      expect(rules).toContain('.dark [role="menu"] :is(');
    });

    it('takes the focus from a row the menu focused itself', async () => {
      toolbar(page);
      show(true);
      opens('<button role="menuitemcheckbox" id="first"></button>');
      const button = document.getElementById('tag')!;
      button.addEventListener('click', () => setTimeout(() => document.getElementById('first')!.focus(), 0));

      await call('lps.openTagMenu');
      await tick();
      await frame();
      await frame();

      expect(document.activeElement?.id).toBe('menu');
    });

    it('goes to the filter field when the menu has one', async () => {
      toolbar(page);
      show(true);
      opens('<input type="text" id="filter"><button role="menuitemcheckbox"></button>');

      await call('lps.openTagMenu');
      await tick();
      await frame();
      await frame();

      expect(document.activeElement?.id).toBe('filter');
    });

    it('does not take a menu of check items for the tag menu', async () => {
      toolbar(page);
      show(true);
      opens('<button role="menuitemcheckbox" id="first"><span data-menu-label>Group by date</span></button>');
      document.getElementById('message')!.focus();

      await call('lps.openTagMenu');
      await tick();
      await frame();
      await frame();

      expect(document.activeElement?.id).toBe('message');
    });

    it('stops trying when the tag button is gone', async () => {
      toolbar(page);
      show(true);
      opens('<button role="menuitemcheckbox" id="first"></button>');
      document.getElementById('message')!.focus();

      await call('lps.openTagMenu');
      document.getElementById('tag')!.closest('[data-overflow-item]')!.remove();
      await tick();
      await frame();
      await frame();

      expect(document.activeElement?.id).toBe('message');
    });

    it('leaves another open menu alone when the tag menu did not open', async () => {
      toolbar(page + '<div id="other" role="menu" tabindex="-1"><button role="menuitemcheckbox"></button></div>');
      show(true);
      document.getElementById('message')!.focus();

      await call('lps.openTagMenu');
      await frame();
      await frame();

      expect(document.activeElement?.id).toBe('message');
    });
  });

  describe('the arrows at the ends of a tag menu', () => {
    // The vendor's menu listens on the window, after ours.
    const vendor = vi.fn();
    const press = (key: string) => {
      const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      document.activeElement!.dispatchEvent(e);

      return e.defaultPrevented;
    };
    const rows = '<button role="menuitemcheckbox" id="a"></button><button role="menuitemcheckbox" id="b"></button><button role="menuitemcheckbox" id="c"></button>';

    beforeEach(async () => {
      toolbar(item(6, '<button id="tag" aria-haspopup="menu"></button>')
        + `<div id="menu" role="menu" tabindex="-1">${rows}</div>`
        + '<div id="plain" role="menu" tabindex="-1"><button role="menuitem" id="only"></button></div>'
        // The vendor's own check items: not a menu of tags.
        + '<div role="menu" tabindex="-1"><button role="menuitemcheckbox" id="check"><span data-menu-label>Group by date</span></button></div>'
        // A tag menu with a filter field and the "New tag" row, as a submenu of a right-click menu.
        + '<div role="menu" tabindex="-1"><button role="menuitem" id="parent"></button><button role="menuitem" id="parent2"></button>'
        + '<div role="menu" tabindex="-1"><input type="text" id="filter"><button role="menuitemcheckbox" id="x"></button><button role="menuitem" id="new"></button></div></div>'
        + '<button id="elsewhere"></button>');
      show(true);
      await call('lps.openTagMenu');
      vendor.mockReset();
      window.addEventListener('keydown', vendor, true);
    });
    afterEach(() => window.removeEventListener('keydown', vendor, true));

    it.each([
      ['a', 'ArrowUp', true], ['c', 'ArrowDown', true], ['menu', 'ArrowUp', true],
      ['a', 'ArrowDown', false], ['b', 'ArrowUp', false], ['b', 'ArrowDown', false], ['c', 'ArrowUp', false], ['menu', 'ArrowDown', false],
      ['c', 'End', false], ['a', 'Enter', false],
      // A menu without tag rows keeps the vendor's way round.
      ['only', 'ArrowDown', false], ['only', 'ArrowUp', false], ['check', 'ArrowDown', false], ['check', 'ArrowUp', false],
      ['parent', 'ArrowUp', false], ['parent2', 'ArrowDown', false],
      ['filter', 'ArrowUp', true], ['filter', 'ArrowDown', false], ['x', 'ArrowUp', false], ['x', 'ArrowDown', false], ['new', 'ArrowDown', true], ['new', 'ArrowUp', false],
      // An element outside every menu keeps its arrows.
      ['elsewhere', 'ArrowUp', false], ['elsewhere', 'ArrowDown', false],
    ])('with the focus on %s, %s is stopped: %s', (id, key, stopped) => {
      document.getElementById(id)!.focus();

      expect(press(key)).toBe(stopped);
      expect(vendor).toHaveBeenCalledTimes(stopped ? 0 : 1);
    });

    it('with the focus on no element, Up is stopped while a tag menu is open, and Down is not', () => {
      (document.activeElement as HTMLElement | null)?.blur();
      const send = (key: string) => {
        const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        document.body.dispatchEvent(e);

        return e.defaultPrevented;
      };

      expect(send('ArrowUp')).toBe(true);
      expect(send('ArrowDown')).toBe(false);

      document.querySelectorAll('[role="menu"]').forEach((el) => el.remove());
      expect(send('ArrowUp')).toBe(false);
    });

    it('leaves a key of a text composition alone', () => {
      document.getElementById('c')!.focus();
      const e = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true, isComposing: true });
      document.activeElement!.dispatchEvent(e);

      expect(e.defaultPrevented).toBe(false);
    });
  });

  describe('the focus after the menu closes', () => {
    // The vendor's menu: the click opens it, and closing it gives the focus to the button a moment after the attribute changes.
    const menu = () => {
      const button = document.getElementById('tag')!;
      button.addEventListener('click', () => button.setAttribute('aria-expanded', 'true'));

      return {
        button,
        close: async (returnFocus = true) => {
          button.setAttribute('aria-expanded', 'false');
          await tick();
          if (returnFocus) button.focus();
        },
      };
    };
    const page = '<button id="message"></button>' + item(6, '<button id="tag" aria-haspopup="menu" aria-expanded="false"></button>');

    it('goes back to the element that had it before the key', async () => {
      toolbar(page);
      show(true);
      const { button, close } = menu();
      document.getElementById('message')!.focus();

      await call('lps.openTagMenu');
      await tick();
      expect(button.getAttribute('aria-expanded')).toBe('true');
      await close();

      expect(document.activeElement?.id).toBe('message');
    });

    it('goes back also when the page draws the open menu after the click', async () => {
      toolbar(page);
      show(true);
      const button = document.getElementById('tag')!;
      button.addEventListener('click', () => setTimeout(() => button.setAttribute('aria-expanded', 'true'), 0));
      document.getElementById('message')!.focus();

      await call('lps.openTagMenu');
      await tick();
      await tick();
      button.setAttribute('aria-expanded', 'false');
      await tick();
      button.focus();

      expect(document.activeElement?.id).toBe('message');
    });

    it('stays on the tag button when the user clicked it while the menu was open', async () => {
      toolbar(page);
      show(true);
      const { button, close } = menu();
      document.getElementById('message')!.focus();

      await call('lps.openTagMenu');
      await tick();
      button.focus();
      await close(false);
      expect(document.activeElement?.id).toBe('tag');

      // The wait has ended: a later focus on the button stays too.
      document.getElementById('message')!.focus();
      button.focus();
      expect(document.activeElement?.id).toBe('tag');
    });

    it('leaves the tag button when the element before cannot take the focus any more', async () => {
      toolbar(page);
      show(true);
      const { close } = menu();
      const message = document.getElementById('message') as HTMLButtonElement;
      message.focus();

      await call('lps.openTagMenu');
      await tick();
      message.disabled = true;
      await close();

      expect(document.activeElement).toBe(document.body);
    });

    it('waits through an attribute change that is not the opening', async () => {
      toolbar('<button id="message"></button>' + item(6, '<button id="tag" aria-haspopup="menu"></button>'));
      show(true);
      const button = document.getElementById('tag')!;
      document.getElementById('message')!.focus();

      await call('lps.openTagMenu');
      button.setAttribute('aria-expanded', 'false');
      await tick();
      button.setAttribute('aria-expanded', 'true');
      await tick();
      button.setAttribute('aria-expanded', 'false');
      await tick();
      button.focus();

      expect(document.activeElement?.id).toBe('message');
    });

    it('gives up after a second when the click opened no menu', async () => {
      toolbar(page);
      show(true);
      const button = document.getElementById('tag')!;
      document.getElementById('message')!.focus();

      await call('lps.openTagMenu');
      await new Promise((r) => setTimeout(r, 1050));
      // A menu the user opens later by mouse is not this key's menu.
      button.setAttribute('aria-expanded', 'true');
      await tick();
      button.setAttribute('aria-expanded', 'false');
      await tick();
      button.focus();

      expect(document.activeElement?.id).toBe('tag');
    });

    it.each([
      ['a second press of the key', () => call('lps.openTagMenu')],
      ['the message being closed', async () => { leave(); show(false); }],
    ])('ends the wait of the press before at %s', async (_name, end) => {
      toolbar(page + '<button id="other"></button>');
      show(true);
      const { button, close } = menu();
      const message = document.getElementById('message')!;
      const returned = vi.fn();
      message.focus();
      message.addEventListener('focus', returned);

      await call('lps.openTagMenu');
      await tick();
      // The menu closes and no focus comes back yet: the first wait is still on.
      await close(false);
      document.getElementById('other')!.focus();
      await end();
      await tick();
      button.setAttribute('aria-expanded', 'false');
      await tick();
      button.focus();

      expect(returned).not.toHaveBeenCalled();
    });

    it('leaves the tag button when no element had the focus, or the element is gone', async () => {
      toolbar(page);
      show(true);
      const first = menu();

      await call('lps.openTagMenu');
      await tick();
      await first.close();
      expect(document.activeElement).toBe(document.body);

      const message = document.getElementById('message')!;
      message.focus();
      await call('lps.openTagMenu');
      await tick();
      message.remove();
      await first.close();
      expect(document.activeElement).toBe(document.body);
    });

    it('takes the focus from the page\'s main when the menu closed without giving it to the button', async () => {
      toolbar(page);
      show(true);
      const main = document.body.appendChild(document.createElement('main'));
      const { close } = menu();

      main.tabIndex = -1;
      document.getElementById('message')!.focus();
      await call('lps.openTagMenu');
      await tick();
      await close(false);
      // The vendor's focus rescue.
      main.focus();
      expect(document.activeElement?.id).toBe('message');

      // With no element to go back to, the focus is on no element.
      (document.activeElement as HTMLElement).blur();
      await call('lps.openTagMenu');
      await tick();
      await close(false);
      main.focus();
      expect(document.activeElement).toBe(document.body);

      // As the page does it: the menu gives the focus to its button, we take it off, and the rescue then acts.
      await call('lps.openTagMenu');
      await tick();
      await close();
      expect(document.activeElement).toBe(document.body);
      main.focus();
      expect(document.activeElement).toBe(document.body);

      // Later a focus on main stays.
      await new Promise((resolve) => setTimeout(resolve, 600));
      main.focus();
      expect(document.activeElement).toBe(main);
      main.remove();
    });

    it('leaves the focus where a click outside the menu put it', async () => {
      toolbar(page + '<button id="other"></button>');
      show(true);
      const { button, close } = menu();
      document.getElementById('message')!.focus();

      await call('lps.openTagMenu');
      await tick();
      document.getElementById('other')!.focus();
      await close(false);
      expect(document.activeElement?.id).toBe('other');

      // Long after the menu closed, the button keeps a focus it gets.
      await new Promise((r) => setTimeout(r, 550));
      button.focus();
      expect(document.activeElement?.id).toBe('tag');
    });

    it('keeps the focus on the tag button when it had it before the key', async () => {
      toolbar(page);
      show(true);
      const { button, close } = menu();
      button.focus();

      await call('lps.openTagMenu');
      await tick();
      await close();

      expect(document.activeElement?.id).toBe('tag');
    });
  });

  it('does nothing and answers false when the button gave way to the ⋮ menu', async () => {
    toolbar(item(6, '<button id="tag" aria-haspopup="menu"></button>', 'display: none'));
    show(true);

    await expect(call('lps.openTagMenu')).resolves.toBe(false);
    expect(clicked).not.toHaveBeenCalled();
  });

  it('does nothing when the toolbar has no tag button, or a disabled one', async () => {
    toolbar(item(5, '<button id="move" aria-haspopup="menu"></button>'));
    show(true);
    await expect(call('lps.openTagMenu')).resolves.toBe(false);

    toolbar(item(6, '<button id="tag" aria-haspopup="menu" disabled></button>'));
    await expect(call('lps.openTagMenu')).resolves.toBe(false);
    expect(clicked).not.toHaveBeenCalled();
  });

  it('does nothing while no message is shown, and needs email:read', async () => {
    toolbar(item(6, '<button id="tag" aria-haspopup="menu"></button>'));
    show(false);

    await expect(call('lps.openTagMenu')).resolves.toBe(false);
    await expect(dispatchApiCall(plugin(['ui:keyboard']), 'lps.openTagMenu', [])).rejects.toThrow('lacks permission "email:read"');
    expect(clicked).not.toHaveBeenCalled();
  });
});

describe('lps.stepConversation', () => {
  let leave: () => void = () => {};
  const show = (shown: boolean) => { leave = registerMailReader(shown, () => null, () => undefined, () => undefined); };

  beforeEach(() => {
    useEmailStore.setState({ selectedEmail: { id: 'open' } as never });
    show(true);
  });
  afterEach(() => {
    leave();
    document.body.innerHTML = '';
    useEmailStore.setState({ selectedEmail: null });
  });

  it('does nothing while no message is shown or a composer is open, and without the Mail page', async () => {
    reader(before(card('a')) + openHeader);

    show(false);
    await p();
    expect(focused()).toBe('body');

    leave();
    await p();
    expect(focused()).toBe('body');
  });

  it('starts from the open message: p selects the message before it, n the message after it', async () => {
    reader(before(card('a') + card('b')) + openHeader + after(card('z')));

    await p();
    expect(focused()).toBe('card:b');

    reader(before(card('a') + card('b')) + openHeader + after(card('z')));
    useEmailStore.setState({ selectedEmail: { id: 'open2' } as never });
    await n();
    expect(focused()).toBe('card:z');
  });

  it('does nothing on the first n when the open message is the last', async () => {
    reader(before(card('a')) + openHeader);

    await n();

    expect(focused()).toBe('body');
  });

  it('walks every stop in the order of the page and stays at both ends', async () => {
    reader(before(card('a') + more + unfolded('b')) + openHeader + after(card('z')));

    await p();
    expect(focused()).toBe('header:b');
    await p();
    expect(focused()).toBe('more');
    await p();
    expect(focused()).toBe('card:a');
    await p();
    expect(focused()).toBe('card:a');
    await n();
    await n();
    await n();
    expect(focused()).toBe('open-header');
    await n();
    expect(focused()).toBe('card:z');
    await n();
    expect(focused()).toBe('card:z');
  });

  it('marks only the selected stop, and keeps the mark while the focus is elsewhere', async () => {
    reader(before(card('a') + card('b')) + openHeader);

    await p();
    await p();
    const marked = () => Array.from(document.querySelectorAll('[data-lps-selected]')).map((el) => el.getAttribute('data-email-id'));
    expect(marked()).toEqual(['a']);
    expect(document.getElementById('lps-selected-stop')!.textContent).toContain('box-shadow: inset 3px 0 0 var(--lps-mark)');

    document.getElementById('list')!.focus();
    expect(marked()).toEqual(['a']);
  });

  const markedStop = () => {
    const el = document.querySelector<HTMLElement>('[data-lps-selected]');

    return el ? (el.matches('[data-mv-open-header]') ? 'open-header' : el.getAttribute('data-email-id')) : null;
  };

  it('marks the open message when its conversation shows, without moving the focus', () => {
    reader(before(card('a')) + openHeader);
    show(true);

    expect(markedStop()).toBe('open-header');
    expect(focused()).toBe('body');
    expect(document.querySelector('[data-mv-open-header]')!.hasAttribute('role')).toBe(false);
  });

  it('marks the open message again after its fold replaced the element, and when the conversation is drawn late', async () => {
    const root = reader('<div data-mv-conversation-pending=""></div>');
    show(true);
    expect(markedStop()).toBeNull();

    root.innerHTML = before(card('a')) + openHeader;
    await tick();
    expect(markedStop()).toBe('open-header');

    root.querySelector('[data-mv-open-header]')!.outerHTML = openFolded('open');
    await tick();
    expect(markedStop()).toBe('open');
  });

  it('moves the mark to the message the user clicked into, and removes it when the message is closed', async () => {
    const root = reader(before(card('a') + unfolded('b')) + openHeader);
    show(true);

    root.querySelector<HTMLElement>('[data-mv-conversation-expanded]')!.focus();
    expect(document.querySelector('[data-lps-selected]')!.matches('[data-mv-conversation-header]')).toBe(true);

    show(false);
    expect(markedStop()).toBeNull();
  });

  it('selects the message the user clicks, through the replacement of its element, and n and p go on from it', async () => {
    const root = reader(before(card('a') + card('b') + card('c')) + openHeader);
    show(true);
    expect(markedStop()).toBe('open-header');

    const b = root.querySelector<HTMLElement>('[data-email-id="b"]')!;
    b.click();
    expect(markedStop()).toBe('b');
    b.outerHTML = unfolded('b');
    await tick();
    expect(document.querySelector('[data-lps-selected]')!.closest('[data-email-id]')!.getAttribute('data-email-id')).toBe('b');
    expect(focused()).toBe('body');

    await p();
    expect(focused()).toBe('card:a');
    root.querySelector<HTMLElement>('#sender')!.click();
    expect(markedStop()).toBe('open-header');
    await p();
    expect(focused()).toBe('card:c');
  });

  it('remembers the message whose body took the focus, after the focus left it without an event', async () => {
    const root = reader(before(card('a') + unfolded('b') + card('c')) + openHeader);
    show(true);
    const frame = root.querySelector<HTMLElement>('iframe')!;
    frame.setAttribute('tabindex', '0');

    frame.focus();
    window.dispatchEvent(new Event('blur'));
    await tick();
    expect(document.querySelector('[data-lps-selected]')!.matches('[data-mv-conversation-header]')).toBe(true);

    // The focus goes to the page body with no focus event.
    frame.removeAttribute('tabindex');
    frame.blur();
    document.getElementById('list')!.focus();
    await p();
    expect(focused()).toBe('card:a');
  });

  it('marks nothing while no plugin has called the group', async () => {
    vi.resetModules();
    const fresh = await import('@/lps/plugin-api');
    reader(before(card('a')) + openHeader);
    const leaveFresh = fresh.registerMailReader(true, () => null, () => undefined, () => undefined);

    expect(markedStop()).toBeNull();
    leaveFresh();
  });

  it('makes the unfolded open message a stop that Enter folds through the header\'s own click', async () => {
    const root = reader(before(card('a')) + openHeader + after(card('z')));
    const header = root.querySelector<HTMLElement>('[data-mv-open-header]')!;
    const click = vi.fn();
    header.addEventListener('click', click);

    await p();
    await n();

    expect(focused()).toBe('open-header');
    expect(header.getAttribute('role')).toBe('button');
    expect(header.tabIndex).toBe(0);

    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    header.dispatchEvent(enter);
    header.querySelector('#sender')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    header.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }));

    expect(click).toHaveBeenCalledTimes(1);
    expect(enter.defaultPrevented).toBe(true);

    await n();
    await p();
    header.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(click).toHaveBeenCalledTimes(2);
  });

  it('starts from the message that holds the focus: an unfolded message\'s body, the open message\'s body', async () => {
    const root = reader(before(card('a') + unfolded('b') + card('c')) + openHeader + after(card('z')));

    root.querySelector<HTMLElement>('[data-mv-conversation-expanded]')!.focus();
    await n();
    expect(focused()).toBe('card:c');

    root.querySelector<HTMLElement>('iframe')!.setAttribute('tabindex', '0');
    root.querySelector<HTMLElement>('iframe')!.focus();
    await p();
    expect(focused()).toBe('card:a');

    root.querySelector<HTMLElement>('#open-body')!.focus();
    await n();
    expect(focused()).toBe('card:z');
  });

  it('goes on from the remembered stop when the focus is outside the reader', async () => {
    reader(before(card('a') + card('b') + card('c')) + openHeader);

    await p();
    await p();
    document.getElementById('list')!.focus();
    await p();

    expect(focused()).toBe('card:a');
  });

  it('forgets the remembered stop when another message is opened', async () => {
    reader(before(card('a') + card('b') + card('c')) + openHeader);

    await p();
    await p();
    document.getElementById('list')!.focus();
    useEmailStore.setState({ selectedEmail: { id: 'other' } as never });
    await p();

    expect(focused()).toBe('card:c');
  });

  it('forgets the remembered stop when the message is closed and opened again', async () => {
    reader(before(card('a') + card('b') + card('c')) + openHeader);

    await p();
    await p();
    document.getElementById('list')!.focus();
    show(false);
    show(true);
    await p();

    expect(focused()).toBe('card:c');
  });

  it('puts the focus back after a fold or an unfold replaced the selected element', async () => {
    const root = reader(before(card('a') + card('b')) + openHeader);

    await p();
    expect(focused()).toBe('card:b');
    // Enter on a button arrives as a click, which our click listener also sees.
    (document.activeElement as HTMLElement).click();
    root.querySelector('[data-email-id="b"]')!.outerHTML = unfolded('b');
    await tick();
    expect(focused()).toBe('header:b');

    (document.activeElement as HTMLElement).click();
    root.querySelector('[data-mv-conversation-expanded]')!.outerHTML = card('b');
    await tick();
    expect(focused()).toBe('card:b');
  });

  it('puts the focus back on the open message through its fold and unfold, and patches the new header', async () => {
    const root = reader(before(card('a')) + openHeader + after(card('z')));

    await p();
    await n();
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    root.querySelector('[data-mv-open-header]')!.outerHTML = openFolded('open');
    await tick();
    expect(focused()).toBe('card:open');

    root.querySelector('[data-mv-open-folded]')!.outerHTML = '<div data-mv-open-header=""></div>';
    await tick();
    expect(focused()).toBe('open-header');
    expect(document.activeElement!.getAttribute('role')).toBe('button');
  });

  it('does not take the focus back when the user moved it before the page changed', async () => {
    const root = reader(before(card('a') + card('b')) + openHeader);

    await p();
    document.getElementById('list')!.focus();
    root.querySelector('[data-email-id="b"]')!.outerHTML = unfolded('b');
    await tick();

    expect(document.activeElement!.id).toBe('list');
  });

  it('selects the message above the count button after Enter removed it, and n goes to the first message it showed', async () => {
    const root = reader(before(card('a') + more + card('d')) + openHeader);

    await p();
    await p();
    expect(focused()).toBe('more');
    (document.activeElement as HTMLElement).click();
    root.querySelector('[data-mv-conversation-more]')!.parentElement!.outerHTML = card('b') + card('c');
    await tick();
    expect(focused()).toBe('card:a');
    expect(markedStop()).toBe('a');
    await n();
    expect(focused()).toBe('card:b');
  });

  it('marks the message above the count button after a click removed it, without taking the focus', async () => {
    const root = reader(before(card('a') + more + card('d')) + openHeader);
    show(true);

    const button = root.querySelector<HTMLElement>('[data-mv-conversation-more]')!;
    button.click();
    button.parentElement!.outerHTML = card('b') + card('c');
    await tick();

    expect(markedStop()).toBe('a');
    expect(focused()).toBe('body');
    await n();
    expect(focused()).toBe('card:b');
  });

  it('does nothing without a reader, and in a message that is not a conversation', async () => {
    document.body.innerHTML = card('outside');
    await n();
    expect(focused()).toBe('body');

    reader('<div id="plain"></div>');
    await p();
    expect(focused()).toBe('body');
  });

  it('finds no stop outside the reader', async () => {
    reader(before(card('a')) + openHeader);
    document.body.insertAdjacentHTML('afterbegin', card('outside'));

    await p();
    await p();

    expect(focused()).toBe('card:a');
  });
});

describe('the search field after Enter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    registerMailReader(false, () => null, () => undefined, () => undefined)();
    document.body.innerHTML = '<form id="search"><input data-search-input></form><form id="other"><input id="name"></form>';
    useEmailStore.setState({ searchQuery: '' });
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
    useEmailStore.setState({ searchQuery: '' });
  });

  const field = () => document.querySelector<HTMLInputElement>('[data-search-input]')!;
  const submit = (id: string) => document.getElementById(id)!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  const type = (text: string) => {
    field().focus();
    field().value = text;
  };

  // The vendor's blur handler cancels the running search when the typed text is not yet the search in force.
  it('keeps the focus until the store holds the typed text, then gives it up', () => {
    type('invoice');
    submit('search');
    vi.advanceTimersByTime(500);
    expect(document.activeElement).toBe(field());

    useEmailStore.setState({ searchQuery: 'invoice' });
    expect(document.activeElement).toBe(field());
    vi.advanceTimersByTime(50);
    expect(document.activeElement).toBe(document.body);
  });

  it('gives up the focus soon after Enter when the typed text is already the search in force', () => {
    useEmailStore.setState({ searchQuery: 'invoice' });
    type('invoice');
    submit('search');
    vi.advanceTimersByTime(50);

    expect(document.activeElement).toBe(document.body);
  });

  it('keeps the focus when the user types on, and when the search never takes the text', () => {
    type('invoice');
    submit('search');
    useEmailStore.setState({ searchQuery: 'invoice' });
    field().value = 'invoice 2026';
    vi.advanceTimersByTime(50);
    expect(document.activeElement).toBe(field());

    submit('search');
    vi.advanceTimersByTime(10_000);
    useEmailStore.setState({ searchQuery: 'invoice 2026' });
    vi.advanceTimersByTime(100);
    expect(document.activeElement).toBe(field());
  });

  describe('the cursor on the first result', () => {
    const cursor = vi.fn();
    let leave: () => void = () => {};
    const results = () => useEmailStore.setState({
      isLoading: false,
      emails: [{ id: 'older' }, { id: 'newest' }, { id: 'second' }] as never,
      listRows: [{ key: 'gone', members: [] }, { key: 'newest', members: ['older'] }, { key: 'second', members: [] }] as never,
    });

    beforeEach(() => {
      cursor.mockClear();
      leave = registerMailReader(false, () => null, () => undefined, () => undefined, cursor);
      useEmailStore.setState({ selectedEmail: null, isLoading: false, emails: [], listRows: null });
    });
    afterEach(() => {
      leave();
      useEmailStore.setState({ selectedEmail: null, isLoading: false, emails: [], listRows: null });
    });

    it('goes on the first row that has a message, once the results have loaded', () => {
      type('invoice');
      submit('search');
      useEmailStore.setState({ searchQuery: 'invoice', isLoading: true });
      vi.advanceTimersByTime(500);
      expect(cursor).not.toHaveBeenCalled();

      results();
      vi.advanceTimersByTime(50);
      expect(cursor.mock.calls).toEqual([[{ id: 'newest' }]]);
    });

    it('waits when a search with filters starts loading a moment after its text is set', () => {
      type('invoice');
      submit('search');
      useEmailStore.setState({ searchQuery: 'invoice' });
      useEmailStore.setState({ isLoading: true });
      vi.advanceTimersByTime(200);
      expect(cursor).not.toHaveBeenCalled();

      results();
      vi.advanceTimersByTime(50);
      expect(cursor).toHaveBeenCalledTimes(1);
    });

    it('takes the first message when the list has no rows', () => {
      type('invoice');
      submit('search');
      useEmailStore.setState({ searchQuery: 'invoice', isLoading: true });
      results();
      useEmailStore.setState({ listRows: null });
      vi.advanceTimersByTime(50);

      expect(cursor.mock.calls).toEqual([[{ id: 'older' }]]);
    });

    it('does nothing when the user moved the cursor, opened a message or searched again while the results loaded', () => {
      type('invoice');
      submit('search');
      useEmailStore.setState({ searchQuery: 'invoice', isLoading: true });
      useEmailStore.setState({ selectedEmail: { id: 'second' } as never });
      results();
      vi.advanceTimersByTime(50);

      useEmailStore.setState({ selectedEmail: null });
      type('other');
      submit('search');
      useEmailStore.setState({ searchQuery: 'other', isLoading: true });
      useEmailStore.setState({ searchQuery: 'third' });
      results();
      vi.advanceTimersByTime(50);

      leave();
      leave = registerMailReader(true, () => null, () => undefined, () => undefined, cursor);
      useEmailStore.setState({ searchQuery: '' });
      type('shown');
      submit('search');
      useEmailStore.setState({ searchQuery: 'shown', isLoading: true });
      results();
      vi.advanceTimersByTime(50);

      expect(cursor).not.toHaveBeenCalled();
    });

    it('does nothing in a layout without a list cursor, and with no results', () => {
      leave();
      leave = registerMailReader(false, () => null, () => undefined, () => undefined, null);
      type('invoice');
      submit('search');
      useEmailStore.setState({ searchQuery: 'invoice', isLoading: true });
      results();
      vi.advanceTimersByTime(50);

      leave();
      leave = registerMailReader(false, () => null, () => undefined, () => undefined, cursor);
      useEmailStore.setState({ searchQuery: '' });
      type('nothing');
      submit('search');
      useEmailStore.setState({ searchQuery: 'nothing', isLoading: true });
      useEmailStore.setState({ isLoading: false, emails: [], listRows: [] as never });
      vi.advanceTimersByTime(50);

      expect(cursor).not.toHaveBeenCalled();
    });
  });

  it('does nothing after Enter in an empty box', () => {
    const cursor = vi.fn();
    const leave = registerMailReader(false, () => null, () => undefined, () => undefined, cursor);
    useEmailStore.setState({ emails: [{ id: 'first' }] as never, isLoading: false });
    type('  ');
    submit('search');
    vi.advanceTimersByTime(200);

    expect(document.activeElement).toBe(field());
    expect(cursor).not.toHaveBeenCalled();
    leave();
    useEmailStore.setState({ emails: [] });
  });

  it('leaves another form and another focused field alone', () => {
    const name = document.querySelector<HTMLInputElement>('#name')!;
    name.focus();
    submit('other');
    submit('search');
    vi.advanceTimersByTime(100);

    expect(document.activeElement).toBe(name);
  });
});
