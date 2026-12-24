import { menuLevelItems } from '@/components/ui/context-menu';
import type { ApiMethods } from '@/lib/plugin-sandbox/api-method';
import type { Email } from '@/lib/jmap/types';
import type { InstalledPlugin, Permission } from '@/lib/plugin-types';
import { refreshMailView } from '@/lib/manual-mail-refresh';
import { sessionClient } from '@/lib/plugin-sandbox/host-api-input';
import { openNewComposerWindow } from '@/lib/popout/open';
import { composerPopoutsAvailable } from '@/lib/popout/support';
import { emailKeyFor } from '@/lib/thread-utils';
import { useAuthStore } from '@/stores/auth-store';
import { useEmailStore } from '@/stores/email-store';
import { endKeyHold, setKeyCondition, setKeyState, setKeyStateCheck } from './plugin-keys';
import { rowRule, selectRows } from './select-rows';
import { goToAllMail, startTagSearch } from './tag-search-box';
import './tag-search-source';
import { setAfterTagPick } from './tag-suggestions';

export { registerMailGoTo } from './tag-search-box';

type Direction = 'next' | 'previous';

interface MailReader {
  shown: boolean;
  step: (direction: 1 | -1) => unknown;
  open: (email: never) => unknown;
  close: () => void;
  cursor: ((email: never) => void) | null;
}

// What `n`/`p` or a click last selected in the open conversation. `before` is the stop above it, which takes its place when the stop is removed.
interface StopMemory {
  openId: string | null;
  key: string;
  before: string | null;
  el: HTMLElement;
  held: boolean;
}

// The places `n`/`p` stop at in an open conversation: a folded message, the header of an unfolded one, the count button.
const STOPS = 'button[data-mv-conversation-card], [data-mv-conversation-header], button[data-mv-conversation-more], [data-mv-open-header]';
const OPEN = 'open';
const MORE = 'more';
const SELECTED = 'data-lps-selected';
// The tag button of the reader toolbar. The vendor gives it no name of its own: its wrapper is the toolbar item with the priority 6.
const TAG_BUTTON = '[data-overflow-item][data-overflow-priority="6"] button[aria-haspopup="menu"]';
// A stripe on the left edge of the selected message. The count button is filled, with the stripe at the row's edge (24px and its border away).
const MARK_RULES = `
[${SELECTED}] { --lps-mark: #1a73e8; --lps-mark-text: #fff; box-shadow: inset 3px 0 0 var(--lps-mark) !important; }
.dark [${SELECTED}] { --lps-mark: #8ab4f8; --lps-mark-text: #202124; }
[${SELECTED}][data-mv-conversation-more] { box-shadow: none !important; background: var(--lps-mark) !important; border-color: var(--lps-mark) !important; color: var(--lps-mark-text) !important; }
[${SELECTED}][data-mv-conversation-more]::before { content: ''; position: absolute; inset-block: 0; inset-inline-start: -25px; width: 3px; background: var(--lps-mark); }
`;
// The vendor's tag rows, and the "New tag" row under them, draw nothing when they have the focus; the arrows would move an invisible highlight.
const TAG_ROW = '[role="menu"] :is([role="menuitemcheckbox"]:not(:has([data-menu-label])), [data-testid="tag-picker-new"]):focus';
const TAG_ROW_RULES = `
${TAG_ROW} { --lps-mark: #1a73e8; background-color: var(--color-muted); box-shadow: inset 3px 0 0 var(--lps-mark); outline: none; }
.dark ${TAG_ROW} { --lps-mark: #8ab4f8; }
`;

// The Mail page's own refresh while the page is mounted; it shows the toolbar's busy state.
let pageRefresh: (() => Promise<void>) | null = null;
let reader: MailReader | null = null;
let memory: StopMemory | null = null;
let watched: HTMLElement | null = null;
let watcher: MutationObserver | null = null;
// Set by the first call of a plugin: without a plugin that uses this group, nothing on the page is marked.
let inUse = false;
// Whether the focus moved after the last step or click: the newer of the two says where the next step starts.
let focusNewer = false;
// Where the vendor's focus rescue (components/layout/focus-rescue.tsx) puts a lost focus, but for the mail list, which draws no ring.
const RESCUED = 'main, [data-pane]:not([data-focus-fallback])';
// Ends the wait for the tag menu that `t` opened last.
let tagMenuWait: (() => void) | null = null;
let tagMenuEnds = false;
// Whether the last hand-over of the Mail page showed a message. Kept apart from `reader`, which each render takes back first.
let shownBefore = false;

/** Method → permission of the plugin API group `lps`, joined into PERM_PER_METHOD. */
export const LPS_PERMS: Readonly<Record<string, Permission | null>> = {
  'lps.closeMessage': 'email:read',
  'lps.goToAllMail': 'email:read',
  'lps.openComposeWindow': 'ui:keyboard',
  'lps.openTagMenu': 'email:read',
  'lps.refreshMail': 'email:read',
  'lps.selectRows': 'email:read',
  'lps.setKeyCondition': 'ui:keyboard',
  'lps.startTagSearch': 'ui:keyboard',
  'lps.stepConversation': 'email:read',
  'lps.stepMailList': 'email:read',
};

function direction(method: string, value: unknown): Direction {
  if (value !== 'next' && value !== 'previous') throw new Error(`${method}: the direction must be "next" or "previous"`);

  return value;
}

/** Runs a method of the group; the host has checked the permission before. */
export const LPS_METHODS: ApiMethods = Object.fromEntries(
  Object.keys(LPS_PERMS).map((method) => [method, { permission: LPS_PERMS[method], run: (plugin: InstalledPlugin, args: unknown[]) => dispatchLps(plugin, method, args) }]),
);

/** Runs a method of the group; the host has checked the permission before. */
export async function dispatchLps(plugin: Pick<InstalledPlugin, 'id'>, method: string, args: unknown[]): Promise<unknown> {
  endKeyHold();
  if (!inUse) {
    inUse = true;
    showStart();
  }

  switch (method) {
    case 'lps.closeMessage':
      return closeMessage();
    case 'lps.goToAllMail':
      return goToAllMail();
    case 'lps.openComposeWindow':
      return openComposeWindow();
    case 'lps.openTagMenu':
      return openTagMenu();
    case 'lps.refreshMail':
      return refreshMail(method);
    case 'lps.selectRows':
      return selectRows(rowRule(method, args[0]));
    case 'lps.setKeyCondition':
      return setKeyCondition(plugin.id, args[0], args[1]);
    case 'lps.startTagSearch':
      return startTagSearch();
    case 'lps.stepConversation':
      return stepConversation(direction(method, args[0]));
    case 'lps.stepMailList':
      return stepMailList(direction(method, args[0]));
    default:
      throw new Error(`Unknown API method "${method}"`);
  }
}

function openEmailId(): string | null {
  return useEmailStore.getState().selectedEmail?.id ?? null;
}

// Without this, Enter on the unfolded open message does nothing: the vendor's header takes no focus and no key.
function patchOpenHeader(el: HTMLElement): void {
  if (!el.matches('[data-mv-open-header]') || el.dataset.lpsStop !== undefined) return;

  el.dataset.lpsStop = '';
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.addEventListener('keydown', (e) => {
    if (e.target !== el || e.key !== 'Enter') return;

    e.preventDefault();
    el.click();
  });
}

function stopKey(el: HTMLElement): string {
  if (el.matches('[data-mv-conversation-more]')) return MORE;
  if (el.matches('[data-mv-open-header]') || el.closest('[data-mv-open-folded]')) return OPEN;

  return `id:${el.closest('[data-email-id]')?.getAttribute('data-email-id') ?? ''}`;
}

function stopsOf(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(STOPS)).filter((el) => !el.closest('[hidden], [inert], [aria-hidden="true"]'));
}

// The stop of the message that holds an element: the stop itself, an unfolded message's body, or the open message.
function stopOf(el: unknown, root: HTMLElement, stops: HTMLElement[]): HTMLElement | null {
  if (!(el instanceof HTMLElement) || !root.contains(el)) return null;

  const own = el.closest<HTMLElement>(STOPS);
  if (own && stops.includes(own)) return own;

  const unfolded = el.closest('[data-mv-conversation-expanded]')?.querySelector<HTMLElement>('[data-mv-conversation-header]');
  if (unfolded) return unfolded;
  if (el === root || el.closest('[data-mv-conversation-before], [data-mv-conversation-after]')) return null;

  return stops.find((stop) => stopKey(stop) === OPEN) ?? null;
}

function remember(el: HTMLElement, stops: HTMLElement[], held: boolean): void {
  const at = stops.indexOf(el);

  memory = { openId: openEmailId(), key: stopKey(el), before: at > 0 ? stopKey(stops[at - 1]) : null, el, held };
  focusNewer = false;
}

// A click on a message selects it. The click often replaces the element (a fold, an unfold), so the focus alone does not show it.
function onClick(e: MouseEvent): void {
  if (!watched) return;

  const stops = stopsOf(watched);
  const stop = stopOf(e.target, watched, stops);
  if (!stop) return;

  // Enter on the selected stop arrives as a click too: the hold stays, so the focus goes to the element that replaces it.
  remember(stop, stops, !!memory?.held && memory.el === stop);
  mark(stop);
}

function addRules(id: string, rules: string): void {
  if (document.getElementById(id)) return;

  const style = document.createElement('style');

  style.id = id;
  style.textContent = rules;
  document.head.appendChild(style);
}

// A mark of our own: an outline did not show on the page, and the browser draws no focus ring when the key came from a message body.
// A rule and an attribute, not an inline style on blur: the window losing the focus also blurs the element.
function mark(el: HTMLElement | null): void {
  if (el) addRules('lps-selected-stop', MARK_RULES);

  for (const old of Array.from(document.querySelectorAll(`[${SELECTED}]`))) if (old !== el) old.removeAttribute(SELECTED);
  el?.setAttribute(SELECTED, '');
}

function select(el: HTMLElement, stops: HTMLElement[]): void {
  patchOpenHeader(el);
  el.focus();
  el.scrollIntoView?.({ block: 'nearest' });
  remember(el, stops, true);
  mark(el);
}

// A fold or an unfold replaces the focused element; the focus goes back to the same message's new element.
function restoreFocus(): void {
  if (!memory || !memory.held || memory.el.isConnected || !watched) return;
  if (memory.openId !== openEmailId()) { memory = null; return; }

  const stops = stopsOf(watched);
  const again = stops.find((el) => stopKey(el) === memory!.key);

  // The count button is gone for good: the message above it is selected, and the next `n` goes to the first message it showed.
  const next = again ?? stops.find((el) => stopKey(el) === memory!.before);

  if (next) select(next, stops);
  else memory = null;
}

// The focus moved: the selection is held only while its own element has the focus, and the mark follows the place the next step starts from.
function onFocusIn(e: FocusEvent): void {
  if (memory) memory.held = e.target === memory.el;

  focusNewer = true;
  showStart();
}

function onFocusAway(): void {
  focusNewer = true;
  // After the event: the element that takes the focus is not the active one yet.
  setTimeout(showStart, 0);
}

// A new reader element is a newly opened message: nothing is remembered from the one before.
function watch(root: HTMLElement): void {
  if (watched === root) return;

  memory = null;
  watcher?.disconnect();
  watched?.removeEventListener('click', onClick, true);
  watched = root;
  root.addEventListener('click', onClick, true);
  watcher = new MutationObserver(() => { restoreFocus(); showStart(); });
  watcher.observe(root, { childList: true, subtree: true });
  document.removeEventListener('focusin', onFocusIn);
  document.addEventListener('focusin', onFocusIn);
  // A click into a message body sends no focusin to this page: the element before loses the focus, or only the window does.
  document.removeEventListener('focusout', onFocusAway);
  document.addEventListener('focusout', onFocusAway);
  window.removeEventListener('blur', onFocusAway);
  window.addEventListener('blur', onFocusAway);
}

// The stop a step starts from: the focused message when the focus moved last, then the remembered stop, then the open message.
function currentStop(root: HTMLElement, stops: HTMLElement[]): HTMLElement | null {
  if (memory && memory.openId !== openEmailId()) memory = null;

  const focused = focusNewer || !memory ? stopOf(document.activeElement, root, stops) : null;

  // Remembered: a click into a message body sends no click to this page, and the focus can leave it again without an event.
  if (focused) {
    remember(focused, stops, !!memory?.held && memory.el === focused);

    return focused;
  }

  const key = memory?.key ?? OPEN;
  const stop = stops.find((el) => stopKey(el) === key);
  if (stop || !memory) return stop ?? null;

  // The remembered stop was removed (the count button after a click): the stop that was above it takes its place.
  const above = stops.find((el) => stopKey(el) === memory!.before);

  if (above) remember(above, stops, false);
  else memory = null;

  return above ?? null;
}

// Marks the stop the next `n` or `p` starts from, so the open message is marked as soon as its conversation shows.
function showStart(): void {
  if (!inUse || typeof document === 'undefined') return;

  const root = reader?.shown ? document.querySelector<HTMLElement>('[data-reader-scroll]') : null;
  if (!root) { mark(null); return; }

  watch(root);
  mark(currentStop(root, stopsOf(root)));
}

function startIndex(root: HTMLElement, stops: HTMLElement[], forward: boolean): number | null {
  const from = currentStop(root, stops);

  return from ? stops.indexOf(from) + (forward ? 1 : -1) : null;
}

/** `n`/`p`: moves the keyboard focus to the next or previous stop of the open conversation. Opens nothing; stays at the ends. */
function stepConversation(to: Direction): void {
  // As the vendor's Mail keys: none while a composer is open or no message is shown.
  if (!reader?.shown) return;

  const root = document.querySelector<HTMLElement>('[data-reader-scroll]');
  if (!root) return;

  watch(root);

  const stops = stopsOf(root);
  const at = startIndex(root, stops, to === 'next');
  if (at === null || at < 0 || at >= stops.length) return;

  select(stops[at], stops);
}

/** `u` with a message open: goes back to the list as Escape does. Answers whether a message was shown. */
function closeMessage(): boolean {
  if (!reader?.shown) return false;

  reader.close();

  return true;
}

/** `Shift+C`: a new message in a window of its own. Answers false where the app offers no such window, or a pop-up blocker refused it. */
function openComposeWindow(): boolean {
  if (!composerPopoutsAvailable()) return false;

  return openNewComposerWindow(useAuthStore.getState().activeAccountId);
}

// In a narrow toolbar the button is in the ⋮ menu and not displayed: the key does nothing then.
function readerTagButton(): HTMLButtonElement | undefined {
  return Array.from(document.querySelectorAll<HTMLButtonElement>(TAG_BUTTON)).find((el) => !el.disabled && el.getClientRects().length > 0);
}

// The tag button of the list toolbar in the layout "search bar on top" has no name either: it is the menu button with the tag icon
// that is not a row's hover button and not the reader's. With a message open the list is laid out with no width and inert;
// behind an inline app it is not displayed.
function listTagButton(): HTMLButtonElement | undefined {
  return Array.from(document.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]')).find((el) => !el.disabled
    && el.getClientRects().length > 0
    && !!el.querySelector(':scope > svg.tabler-icon-tag')
    && !el.matches('[data-testid="hover-action-tag"]')
    && !el.closest('[data-overflow-item], [inert], [role="menu"]'));
}

/** The key state `rows-selected`: rows are ticked in the list, no message is shown and no composer is open. */
function rowsSelected(): boolean {
  // The page hands a cursor function over only in the layout with a list cursor and while no composer is open.
  return !!reader && !reader.shown && reader.cursor !== null && useEmailStore.getState().selectedEmailKeys.size > 0;
}

/** `t`: clicks the tag button of the reader toolbar with a message open, else of the list toolbar with rows ticked. Answers whether the button was there. */
function openTagMenu(): boolean {
  const button = reader?.shown ? readerTagButton() : rowsSelected() ? listTagButton() : undefined;
  if (!button) return false;
  // A click on the button of an open menu closes it; two fast presses can both arrive before the first one opened it.
  if (button.getAttribute('aria-expanded') === 'true') return true;

  const before = document.activeElement;

  // Before the click: the menu adds its own key listener when it opens, and ours must run first.
  if (!tagMenuEnds) {
    tagMenuEnds = true;
    window.addEventListener('keydown', stopAtTagMenuEnds, true);
  }

  button.click();
  if (before !== button) returnFocusAfter(button, before);
  addRules('lps-tag-menu', TAG_ROW_RULES);
  focusTagMenu(button, 30);

  return true;
}

// A row of the vendor's tag picker. The menu's own check items ("Group by date") have the same role and a label element inside.
function isTagRow(el: HTMLElement): boolean {
  return el.matches('[role="menuitemcheckbox"]') && !el.querySelector('[data-menu-label]');
}

// A menu level whose own entries include tag rows.
function isTagMenu(menu: HTMLElement): boolean {
  return menuLevelItems(menu).some(isTagRow);
}

function openTagMenus(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="menu"]')).filter((el) => !el.parentElement?.closest('[role="menu"]') && isTagMenu(el));
}

// The vendor's menu goes round from the last row to the first and back. In a menu of tags the arrows stay at the ends,
// and Up does nothing while no row is highlighted. From the first use of `t` on, also for a tag menu opened by mouse.
function stopAtTagMenuEnds(e: KeyboardEvent): void {
  if (e.isComposing || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;

  const active = document.activeElement;
  const menu = active instanceof HTMLElement ? active.closest<HTMLElement>('[role="menu"]') : null;
  // The focus is on no element (a tag was just created in the menu): the vendor's Up would go to the last entry.
  const outside = !menu && (!active || active === document.body) && e.key === 'ArrowUp' && openTagMenus().length > 0;

  if (!outside) {
    if (!menu || !isTagMenu(menu)) return;

    const items = menuLevelItems(menu);
    const at = items.indexOf(active as HTMLElement);
    if (e.key === 'ArrowDown' ? at !== items.length - 1 : at > 0) return;
  }

  e.preventDefault();
  e.stopImmediatePropagation();
}

// The focus goes into the opened menu: to its filter field, or without one to the menu itself, so that no row is highlighted
// until Down. A message body that had the focus keeps the arrow keys for itself, so the focus must not stay there.
// The vendor's menu cannot take the focus before it is placed, so this tries again for some frames.
function focusTagMenu(button: HTMLElement, tries: number): void {
  if (!button.isConnected) return;

  const menu = button.getAttribute('aria-expanded') === 'true' ? openTagMenus().at(-1) : undefined;
  const target = menu?.querySelector<HTMLElement>('input[type="text"]') ?? menu;

  target?.focus({ preventScroll: true });
  if (target && document.activeElement === target) return;
  if (tries > 0) requestAnimationFrame(() => focusTagMenu(button, tries - 1));
}

// With the focus on no element after the menu, the vendor's focus rescue takes the menu's filter field for the element that
// lost it (the button left before its focus was noted) and puts the focus on the page's <main>, which draws a ring around
// the whole content. The rescue acts within a frame or two; after our blur it finds <main> still there and does nothing.
function keepOffMain(): void {
  const onFocus = (e: FocusEvent) => {
    if (e.target instanceof HTMLElement && e.target.matches(RESCUED)) e.target.blur();
  };

  document.addEventListener('focusin', onFocus);
  setTimeout(() => document.removeEventListener('focusin', onFocus), 500);
}

// The vendor's menu gives the focus to the button that opened it when it closes; Space and Enter would then press the tag button.
// The focus goes back to the element that had it before `t`, or to no element when none had it or it cannot take it.
function returnFocusAfter(button: HTMLElement, before: Element | null): void {
  let opened = false;
  let byHand = false;
  let limit: ReturnType<typeof setTimeout> | undefined;
  const isOpen = () => button.getAttribute('aria-expanded') === 'true';
  const done = () => {
    menuWatcher.disconnect();
    button.removeEventListener('focus', onFocus);
    document.removeEventListener('focusin', onRescue);
    clearTimeout(limit);
    if (tagMenuWait === done) tagMenuWait = null;
  };
  const back = () => {
    done();
    if (before instanceof HTMLElement && before.isConnected && before !== document.body) before.focus({ preventScroll: true });

    const active = document.activeElement;

    if (active instanceof HTMLElement && active !== before && (active === button || active.matches(RESCUED))) active.blur();
    if (document.activeElement === document.body) keepOffMain();
  };
  // The menu closed without giving the focus to its button.
  const onRescue = (e: FocusEvent) => {
    if (opened && !byHand && !isOpen() && e.target instanceof HTMLElement && e.target.matches(RESCUED)) back();
  };
  // A focus while the menu is open is the user's own click on the button: the focus stays where they put it.
  const onFocus = () => {
    if (isOpen()) byHand = true;
    else if (opened && !byHand) back();
  };
  const menuWatcher = new MutationObserver(() => {
    if (isOpen()) { opened = true; clearTimeout(limit); return; }
    if (!opened) return;

    menuWatcher.disconnect();
    if (byHand) { done(); return; }
    if (document.activeElement === button) { back(); return; }

    // The menu returns the focus in an effect, which can run after this.
    limit = setTimeout(done, 500);
  });

  tagMenuWait?.();
  tagMenuWait = done;
  button.addEventListener('focus', onFocus);
  document.addEventListener('focusin', onRescue);
  menuWatcher.observe(button, { attributes: true, attributeFilter: ['aria-expanded'] });
  // The page can draw the open menu within the click itself, before this function runs.
  opened = isOpen();
  // The click opened no menu.
  if (!opened) limit = setTimeout(done, 1000);
}

/** `j`/`k` with a message open: opens the next or previous row of the mail list. Stays at the ends. */
async function stepMailList(to: Direction): Promise<void> {
  if (!reader?.shown) return;

  const { selectedEmail, listRows } = useEmailStore.getState();
  if (!selectedEmail) return;

  const openKey = emailKeyFor(selectedEmail);
  const row = listRows?.find((r) => r.key === openKey || r.members.includes(openKey));
  // The vendor's step answers the first or last row for a message that has no row; the keys do nothing there.
  if (listRows && listRows.length > 0 && !row) return;

  const email = reader.step(to === 'next' ? 1 : -1) as Email | null | undefined;
  if (!email) return;

  // At an end the vendor's step answers the open row itself; opening it would load the message again.
  const key = emailKeyFor(email);
  if (key === openKey || row?.key === key || row?.members.includes(key)) return;

  await reader.open(email as never);
}

// The store keeps its failures in `error` and does not clear it on success; only a changed value is new.
async function refreshMail(method: string): Promise<void> {
  const client = sessionClient(method);
  const before = useEmailStore.getState().error;
  await (pageRefresh ? pageRefresh() : refreshMailView(client));
  const after = useEmailStore.getState().error;
  if (after && after !== before) throw new Error(after);
}

/**
 * The Mail page hands over, on each render, whether a message is shown, its row step and open functions, what Escape does,
 * and how a row gets the list cursor (null outside the layout that has one).
 * `shown` is the key state `message-open`. Returns the function that takes them back.
 */
export function registerMailReader<T>(shown: boolean, step: (direction: 1 | -1) => T | null | undefined, open: (email: T) => unknown, close: () => void, cursor: ((email: T) => void) | null = null): () => void {
  const mine: MailReader = { shown, step, open: open as (email: never) => unknown, close, cursor: cursor as MailReader['cursor'] };

  releaseSearchFocus();

  reader = mine;
  setKeyState('message-open', shown);
  // The message was closed: the next `n` or `p` starts from the open message again, and a tag menu left open is gone with its button.
  if (!shown) {
    memory = null;
    // Only at the change: the list renders often, and a menu `t` opened there must keep its wait.
    if (shownBefore) tagMenuWait?.();
  }
  shownBefore = shown;
  showStart();

  return () => {
    if (reader !== mine) return;

    reader = null;
    setKeyState('message-open', false);
  };
}

// Not part of the plugin API: two fixes of the page after Enter runs a search, installed with the Mail page's first hand-over.
// The search field gives up the focus, so the single keys work in the results, and the first result gets the cursor,
// so `j`/`k` do not start from a message that was open before. The vendor's form (components/search/search-box.tsx)
// keeps the focus; its field carries `data-search-input`.
// Trap: the field's blur handler hands a text that differs from the search in force to `setSearchQuery`, which
// cancels the running search. So the blur waits until the store holds the typed text and the page has drawn it.
let searchFocusReleased = false;
function releaseSearchFocus(): void {
  if (searchFocusReleased || typeof document === 'undefined') return;

  searchFocusReleased = true;
  document.addEventListener('submit', (e) => {
    const field = e.target instanceof Element ? e.target.querySelector('[data-search-input]') : null;
    const active = document.activeElement;
    if (!field || !(active instanceof HTMLInputElement) || !field.contains(active)) return;

    // Enter in an empty box runs no search (it leaves one, or does nothing): the cursor of the folder stays.
    if (active.value.trim()) releaseAfterSearch(active, active.value);
  });
}

/** After a search with this text was started from the box: the box gives up the focus and the first result gets the cursor. Also for a pick from the list of the box, which sends no `submit`. */
export function releaseAfterSearch(active: HTMLInputElement, text: string): void {
  const selectedBefore = openEmailId();
  const mail = () => useEmailStore.getState();
  let phase: 'query' | 'results' | 'settling' | 'done' = 'query';
  const finish = () => {
    phase = 'done';
    unsubscribe();
  };
  const check = () => {
    if (phase === 'query' && mail().searchQuery === text && active.value === text) {
      phase = 'results';
      setTimeout(() => { if (document.activeElement === active && mail().searchQuery === active.value) active.blur(); }, 50);
    }
    if (phase !== 'results' || mail().isLoading) return;

    // The list draws its rows after the results arrive; a search with filters starts loading a moment after the text is set.
    phase = 'settling';
    setTimeout(() => {
      if (phase !== 'settling') return;
      if (mail().isLoading) { phase = 'results'; return; }

      finish();
      cursorOnFirstRow(text, selectedBefore);
    }, 50);
  };
  const unsubscribe = useEmailStore.subscribe(check);

  // A search that never takes the typed text (a trimmed one, a failed one) leaves the focus and the cursor where they are.
  setTimeout(finish, 10_000);
  check();
}

// Not when the user moved the cursor or opened a message while the results loaded.
function cursorOnFirstRow(text: string, selectedBefore: string | null): void {
  const { searchQuery, emails, listRows } = useEmailStore.getState();
  if (!reader?.cursor || reader.shown || searchQuery !== text || openEmailId() !== selectedBefore) return;

  const byKey = new Map(emails.map((email) => [emailKeyFor(email), email] as const));
  const first = listRows?.map((row) => byKey.get(row.key)).find(Boolean) ?? emails[0];

  if (first) reader.cursor(first as never);
}

/** The Mail page hands over its refresh; returns the function that takes it back. */
export function registerMailRefresh(refresh: () => Promise<void>): () => void {
  pageRefresh = refresh;

  return () => {
    if (pageRefresh === refresh) pageRefresh = null;
  };
}

setKeyStateCheck('rows-selected', rowsSelected);
setAfterTagPick(releaseAfterSearch);
