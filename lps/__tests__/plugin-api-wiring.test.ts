/** api.lps in the sandbox runtime: fails if a vendor merge drops our line from runtime.tsx. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { markTestHostMessage } from '@/lib/__tests__/helpers/host-message';
import path from 'node:path';
import React from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';

vi.mock('@/stores/toast-store', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

const HOST_ORIGIN = window.location.origin;

function post(source: unknown, data: unknown): void {
  const ev = new MessageEvent('message', { data, origin: HOST_ORIGIN });
  Object.defineProperty(ev, 'source', { value: source });
  window.dispatchEvent(markTestHostMessage(ev));
}

describe('api.lps in the sandbox', () => {
  let hostWindow: { postMessage: ReturnType<typeof vi.fn> };
  const realParent = Object.getOwnPropertyDescriptor(window, 'parent');
  const g = globalThis as { __pluginApi?: { lps?: { refreshMail(): Promise<void> } } };

  beforeEach(() => {
    vi.resetModules();
    hostWindow = { postMessage: vi.fn() };
    Object.defineProperty(window, 'parent', { configurable: true, get: () => hostWindow as unknown as Window });
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    delete g.__pluginApi;
    if (realParent) Object.defineProperty(window, 'parent', realParent);
  });

  it('api.lps.refreshMail sends lps.refreshMail to the host', async () => {
    const bundle = 'module.exports = { activate: function (api) { globalThis.__pluginApi = api; } };';
    const { SandboxRuntime } = await import('@/lib/plugin-sandbox/runtime');
    render(React.createElement(SandboxRuntime));
    post(hostWindow, {
      type: 'init',
      payload: {
        mode: 'background', pluginId: 'p', tier: 'privileged', locale: 'en',
        manifest: { id: 'p', version: '1.0.0', permissions: ['email:read'], settings: {} },
        code: bundle,
        hostFeatures: { externalSenderLabel: false, externalRecipientWarning: false, noThirdPartyTraffic: false },
      },
    });
    await waitFor(() => expect(g.__pluginApi).toBeDefined());

    expect(typeof g.__pluginApi!.lps?.refreshMail).toBe('function');
    void g.__pluginApi!.lps!.refreshMail().catch(() => {});
    const sent = hostWindow.postMessage.mock.calls.map((c) => c[0] as { type: string; method: string; args: unknown[] }).filter((m) => m.type === 'api-request');
    expect(sent.at(-1)).toMatchObject({ method: 'lps.refreshMail', args: [] });

    const lps = g.__pluginApi!.lps as unknown as Record<string, (...a: unknown[]) => Promise<void>>;
    const last = () => hostWindow.postMessage.mock.calls.map((c) => c[0] as { type: string; method: string; args: unknown[] }).filter((m) => m.type === 'api-request').at(-1);
    void lps.setKeyCondition('listNext', 'message-open').catch(() => {});
    expect(last()).toMatchObject({ method: 'lps.setKeyCondition', args: ['listNext', 'message-open'] });
    void lps.stepConversation('next').catch(() => {});
    expect(last()).toMatchObject({ method: 'lps.stepConversation', args: ['next'] });
    void lps.stepMailList('previous').catch(() => {});
    expect(last()).toMatchObject({ method: 'lps.stepMailList', args: ['previous'] });
    void lps.closeMessage().catch(() => {});
    expect(last()).toMatchObject({ method: 'lps.closeMessage', args: [] });
    void lps.openTagMenu().catch(() => {});
    expect(last()).toMatchObject({ method: 'lps.openTagMenu', args: [] });
    void lps.goToAllMail().catch(() => {});
    expect(last()).toMatchObject({ method: 'lps.goToAllMail', args: [] });
    void lps.startTagSearch().catch(() => {});
    expect(last()).toMatchObject({ method: 'lps.startTagSearch', args: [] });
    void lps.openComposeWindow().catch(() => {});
    expect(last()).toMatchObject({ method: 'lps.openComposeWindow', args: [] });
    void lps.selectRows('unread').catch(() => {});
    expect(last()).toMatchObject({ method: 'lps.selectRows', args: ['unread'] });
  }, 30_000);
});

// The Mail page's two lines in mail-app.tsx: without them `u` still refreshes, but the Refresh button does not spin.
describe('the Mail page registers its refresh', () => {
  it('imports registerMailRefresh and registers handleManualRefresh', () => {
    const source = readFileSync(path.resolve(__dirname, '../../components/mail/mail-app.tsx'), 'utf8');

    expect(source).toContain('import { registerMailGoTo, registerMailReader, registerMailRefresh } from "@/lps/plugin-api";');
    expect(source).toContain('useEffect(() => registerMailRefresh(handleManualRefresh), [handleManualRefresh]);');
  });

  // Without this line `j`/`k` stay the vendor's with a message open. `!showComposer` keeps them from closing an open reply, `!inlineApp` from opening mail behind an inline app.
  it('hands over whether a message is shown, its row step, its open function, what Escape does and how a row gets the cursor, on each render', () => {
    const source = readFileSync(path.resolve(__dirname, '../../components/mail/mail-app.tsx'), 'utf8');

    expect(source).toContain('useEffect(() => registerMailReader(mvShell && !!selectedEmail && !cursorOnly && !showComposer && mailShortcutsApply && !inlineApp, stepFrom, (email) => handleEmailSelect(email), keyboardHandlers.onCloseEmail, mvShell && !showComposer ? (email) => { void handleEmailSelect(email, { cursor: true }); setCursorOnly(true); } : null));');
  });

  // The reader's markers that `n`/`p` find their stops by: a vendor rename makes the keys pass a message by, and nothing else reports it.
  it('the reader still has the markers of the stops', () => {
    const source = ['email-viewer.tsx', 'mv-conversation.tsx', 'reader-sender-header.tsx'].map((file) => readFileSync(path.resolve(__dirname, '../../components/email', file), 'utf8')).join('\n');

    for (const marker of ['data-reader-scroll=""', 'data-mv-conversation-card=""', 'data-mv-conversation-header=""', 'data-mv-conversation-more=""', 'data-mv-conversation-expanded=""', 'data-mv-open-folded=""', 'data-mv-open-header={', 'data-mv-conversation-before=""', 'data-mv-conversation-after=""']) {
      expect(source).toContain(marker);
    }
  });

  // What `t` finds the tag button by: the toolbar item with the priority 6. A vendor renumbering makes the key do nothing or open another menu.
  it('the tag button is still the toolbar item with the priority 6', () => {
    const source = readFileSync(path.resolve(__dirname, '../../components/email/reader-toolbar.tsx'), 'utf8');
    const item = source.indexOf('<div data-overflow-item data-overflow-priority="6"');
    // Up to the menu the button opens: the item's own markup, with the one button in it.
    const next = source.indexOf('<ContextMenu ref={tagMenu.menuRef}', item);

    expect(source).toContain("'6': 'tag',");
    expect(source.match(/data-overflow-priority="6"/g)).toHaveLength(1);
    expect(source.slice(item, next)).toMatch(/aria-haspopup="menu"\s+aria-expanded=\{tagMenuOpen\}/);
    expect(source.slice(item, next).match(/<[Bb]utton\b/g)).toHaveLength(1);
  });

  // What `t` finds the list toolbar's tag button by: a menu button with the tag icon as its child, apart from a row's hover button by that button's test id.
  it('the list toolbar still has its tag button as a menu button with the icon inside', () => {
    const toolbar = readFileSync(path.resolve(__dirname, '../../components/email/mv-list-toolbar.tsx'), 'utf8');
    const hover = readFileSync(path.resolve(__dirname, '../../components/email/email-hover-actions.tsx'), 'utf8');

    expect(toolbar).toMatch(/<button\s+type="button"\s+\{\.\.\.toggleFrom\(tagMenu\)\}\s+aria-haspopup="menu"\s+aria-expanded=\{tagOpen\}[^>]*>\s*<Tag className="[^"]*" \/>\s*<\/button>/);
    expect(toolbar.match(/<Tag\b/g)).toHaveLength(1);
    expect(hover).toContain('data-testid={`hover-action-${actionId}`}');
    expect(hover).toContain('aria-haspopup={actionId === "tag" ? "menu" : undefined}');
  });

  it('the tag icon is drawn with the class tabler-icon-tag', async () => {
    const { Tag } = await import('@/components/icons');
    const { container } = render(React.createElement(Tag));

    expect(container.querySelector('svg.tabler-icon-tag')).not.toBeNull();
  });

  // The marker our code finds the search field by; without it the field keeps the focus after Enter, and nothing else reports it.
  it('the search box still marks its field and submits through a form', () => {
    const source = readFileSync(path.resolve(__dirname, '../../components/search/search-box.tsx'), 'utf8');

    expect(source).toContain('data-search-input');
    expect(source).toContain('<form');
    expect(source).toContain('if (!tagSearch(draft)) commitDraft();');
  });

  it('the tags of tag: in the search box are registered with the plugin API, and the vendor still calls our function', () => {
    expect(readFileSync(path.resolve(__dirname, '../plugin-api.ts'), 'utf8')).toContain("import './tag-search-source';");
    expect(readFileSync(path.resolve(__dirname, '../tag-search-source.ts'), 'utf8')).toContain('setTagSearchSource(searchTags);');
    expect(readFileSync(path.resolve(__dirname, '../../lib/jmap/search-utils.ts'), 'utf8')).toContain('property === "text" ? tagSearch(raw) : null');
  });

  it('the Mail page hands over its g then a letter, and the help row names the letters of the table', () => {
    const page = readFileSync(path.resolve(__dirname, '../../components/mail/mail-app.tsx'), 'utf8');
    const keys = readFileSync(path.resolve(__dirname, '../../hooks/use-keyboard-shortcuts.ts'), 'utf8');
    const help = readFileSync(path.resolve(__dirname, '../../lib/keyboard-shortcuts/mail.ts'), 'utf8');

    expect(page).toContain('useEffect(() => registerMailGoTo(keyboardHandlers.onGoToMailbox), [keyboardHandlers]);');
    expect(keys).toContain("n: 'sent',");
    expect(keys).toMatch(/GoToMailboxTarget = [^;]*'inbox'[^;]*'all'/);
    expect(help).toContain('"g → i / s / n / d / a"');
  });

  it('the vendor\'s suggestion list still asks for our tag rows, draws them and picks them', () => {
    const box = readFileSync(path.resolve(__dirname, '../../components/search/search-box.tsx'), 'utf8');
    const list = readFileSync(path.resolve(__dirname, '../../components/search/search-suggestions.tsx'), 'utf8');
    const kinds = readFileSync(path.resolve(__dirname, '../../lib/search-suggestions.ts'), 'utf8');

    expect(box).toContain('const tags = tagSuggestions(draft);');
    expect(box).toContain('if (suggestion.kind === "recent" || suggestion.kind === "tag") {');
    expect(box).toContain('aria-activedescendant={activeIndex >= 0 ? suggestionOptionId(listId, activeIndex) : undefined}');
    expect(list).toContain('if (suggestion.kind === "tag") return <TagSuggestionRow');
    expect(kinds).toContain('  | TagSuggestion;');
    expect(readFileSync(path.resolve(__dirname, '../plugin-api.ts'), 'utf8')).toContain('setAfterTagPick(releaseAfterSearch);');
  });

  it('the host passes the calling plugin to our dispatcher', () => {
    const source = readFileSync(path.resolve(__dirname, '../../lib/plugin-sandbox/host-api.ts'), 'utf8');

    expect(source).toContain("import { LPS_METHODS } from '@/lps/plugin-api';");
    expect(source).toMatch(/API_AREAS: readonly ApiMethods\[\] = \[[^\]]*\n {2}LPS_METHODS,\n\];/);
  });
});
