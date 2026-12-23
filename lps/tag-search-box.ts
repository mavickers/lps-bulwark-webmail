// The search box side of `tag:{tag}`: the key `g` then `t` leaves `tag:` in the box, and a `tag:` with nothing after it never becomes a search.
// The vendor's box (components/search/search-box.tsx) keeps its text in a state of its own and has no call that sets it,
// so the text is set as typing sets it: the value, then an `input` event.
import { DEFAULT_SEARCH_FILTERS } from '@/lib/jmap/search-utils';
import { useAuthStore } from '@/stores/auth-store';
import { useEmailStore } from '@/stores/email-store';
import { tagPicked, tagSuggestions } from './tag-suggestions';

type GoTo = (target: 'inbox') => void;

const FIELD = '[data-search-input]';
const START = 'tag:';
// After Enter the vendor's form ends the search in force, and the page draws that; a search started before would be ended with it.
export const AFTER_SUBMIT_MS = 50;
// Bulwark has no view of every message, and its "All Mail" is one folder. Every message has a size, so this condition holds for each;
// the store's offline search knows it too. The chip under the box carries the label and ends the list.
const ALL_MAIL = { pluginId: 'lps', label: 'All mail', filter: { minSize: 0 } };
const SEARCH_END_WAIT_MS = 2000;

let goTo: GoTo | null = null;

/** The Mail page hands over its `g` then a letter; returns the function that takes it back. */
export function registerMailGoTo(go: GoTo | undefined): () => void {
  goTo = go ?? null;

  return () => {
    if (goTo === go) goTo = null;
  };
}

/** Opens the Inbox as `g` then `i` does, which also ends a search with a tag word. Answers false when no Mail page is shown. */
export function openInbox(): boolean {
  goTo?.('inbox');

  return goTo !== null;
}

// A search in a tag view, or in a view such as "All starred", finds only that view's messages: the Inbox is opened first. Answers whether it was.
export function leaveNarrowView(): boolean {
  const { selectedKeyword, crossView } = useEmailStore.getState();
  if (!selectedKeyword && !crossView) return false;

  goTo?.('inbox');

  return true;
}

function searchField(): HTMLInputElement | null {
  return Array.from(document.querySelectorAll<HTMLInputElement>(FIELD)).find((el) => !el.disabled && !el.closest('[inert], [hidden]')) ?? null;
}

function setText(field: HTMLInputElement, text: string): void {
  // The prototype's setter: React replaces the field's own and would not see the change.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

// Runs `then` once the store holds no search text and the page has had time to draw that; gives up when the search does not end.
function afterSearchEnded(then: () => void): void {
  const ended = () => !useEmailStore.getState().searchQuery;
  const run = () => setTimeout(() => { if (ended()) then(); }, AFTER_SUBMIT_MS);
  if (ended()) { run(); return; }

  const stop = useEmailStore.subscribe(() => {
    if (!ended()) return;

    stop();
    clearTimeout(giveUp);
    run();
  });
  const giveUp = setTimeout(stop, SEARCH_END_WAIT_MS);
}

/** `g` then `a`: every message, from a tag view by way of the Inbox. Answers false without a session. */
export function goToAllMail(): boolean {
  if (!useAuthStore.getState().client) return false;

  // The page opens the Inbox and loads it; the list is started after that, or it would be the view's.
  if (leaveNarrowView()) setTimeout(showAllMail, AFTER_SUBMIT_MS);
  else showAllMail();

  return true;
}

// Every message of all folders except Spam and Trash, as a search with one condition that each message meets (the vendor's `search.run` does the same with a plugin's filter).
function showAllMail(): void {
  const { client } = useAuthStore.getState();
  if (!client) return;

  const mail = useEmailStore.getState();
  mail.setSearchQuery('');
  mail.setSearchMailboxId('');
  mail.setSearchFilters({ ...DEFAULT_SEARCH_FILTERS, pluginFilter: ALL_MAIL });
  void mail.advancedSearch(client).catch(() => {});
}

function loneTagField(target: EventTarget | null): HTMLInputElement | null {
  if (!(target instanceof HTMLInputElement) || !target.matches(FIELD)) return null;

  return target.value.trim().toLowerCase() === START ? target : null;
}

/** `g` then `t`: the focus goes to the search box, which is emptied and gets `tag:`. Answers false when no search box is shown. */
export function startTagSearch(): boolean {
  const field = searchField();
  if (!field) return false;

  const fill = () => {
    setText(field, START);
    field.setSelectionRange(START.length, START.length);
  };

  field.focus();
  // The page may end a search in force as it opens the Inbox, and the box then takes the ended search's text: `tag:` is set after that.
  if (leaveNarrowView()) setTimeout(() => { if (document.activeElement === field) fill(); }, AFTER_SUBMIT_MS);
  else fill();

  return true;
}

// The box stores its text when it loses the focus, and the next refresh would search for the word "tag:": the box gets the search in force back, normally none.
function onFocusOut(e: FocusEvent): void {
  const field = loneTagField(e.target);
  if (!field) return;

  // Into the suggestion list of the box: the vendor keeps the text then, and so do we.
  const list = document.getElementById(field.getAttribute('aria-controls') ?? '');
  if (e.relatedTarget instanceof Node && list?.contains(e.relatedTarget)) return;

  setText(field, useEmailStore.getState().searchQuery ?? '');
}

// Enter while the list of the box shows tags. Answers whether a tag row takes this Enter.
function pickTagRow(field: HTMLInputElement): boolean {
  if (field.getAttribute('aria-expanded') !== 'true') return false;

  // A row highlighted with the arrow keys: the vendor's list picks it and starts the search, with no `submit` of the form.
  const highlighted = document.getElementById(field.getAttribute('aria-activedescendant') || ' ');
  if (highlighted) {
    const query = highlighted.getAttribute('data-lps-tag-query');
    // After the vendor's pick: it closes an open message, and what follows the search reads the state after that.
    if (query) setTimeout(() => tagPicked(query), 0);

    return query !== null;
  }

  // No row highlighted and one match: the word is completed, and the form's submit, which follows this key, runs the completed text.
  const only = tagSuggestions(field.value)?.find((row) => row.only);
  if (only) setText(field, only.query);

  return !!only;
}

// Enter on `tag:` alone, as Gmail: the box is emptied, the vendor's form ends a search in force, and every message shows.
function onEnter(e: KeyboardEvent): void {
  if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;

  if (e.target instanceof HTMLInputElement && e.target.matches(FIELD) && pickTagRow(e.target)) return;

  const field = loneTagField(e.target);
  // A highlighted row of the suggestion list takes the Enter.
  if (!field || field.getAttribute('aria-activedescendant')) return;

  setText(field, '');
  // After this event: the form's submit, which ends a search in force, comes with it.
  setTimeout(() => {
    // The box gives up the focus, so `j` and `k` work in the list at once.
    if (document.activeElement === field) field.blur();
    afterSearchEnded(goToAllMail);
  }, 0);
}

// On the document, in the capture phase: before the handlers that React runs from its root.
if (typeof document !== 'undefined') {
  document.addEventListener('focusout', onFocusOut, true);
  document.addEventListener('keydown', onEnter, true);
}
