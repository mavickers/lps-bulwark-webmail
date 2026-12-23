// The search box side of `tag:{tag}`: the key `g` then `t` leaves `tag:` in the box, and a `tag:` with nothing after it never becomes a search.
// The vendor's box (components/search/search-box.tsx) keeps its text in a state of its own and has no call that sets it,
// so the text is set as typing sets it: the value, then an `input` event.
import { useEmailStore } from '@/stores/email-store';

type GoTo = (target: 'inbox' | 'all') => void;

const FIELD = '[data-search-input]';
const START = 'tag:';
// After Enter the vendor's form ends the search in force. The page's go-to reads the search from its last drawing,
// so it must have drawn the ended search before it opens a folder, or the old search runs again in that folder.
const AFTER_SUBMIT_MS = 50;
const SEARCH_END_WAIT_MS = 2000;

let goTo: GoTo | null = null;

/** The Mail page hands over its `g` then a letter; returns the function that takes it back. */
export function registerMailGoTo(go: GoTo | undefined): () => void {
  goTo = go ?? null;

  return () => {
    if (goTo === go) goTo = null;
  };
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

function loneTagField(target: EventTarget | null): HTMLInputElement | null {
  if (!(target instanceof HTMLInputElement) || !target.matches(FIELD)) return null;

  return target.value.trim().toLowerCase() === START ? target : null;
}

/** `g` then `t`: the focus goes to the search box, which is emptied and gets `tag:`. Answers false when no search box is shown. */
export function startTagSearch(): boolean {
  const field = searchField();
  if (!field) return false;

  // A search in a tag view finds only the messages that have that tag too.
  if (useEmailStore.getState().selectedKeyword) goTo?.('inbox');

  field.focus();
  setText(field, START);
  field.setSelectionRange(START.length, START.length);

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

// Enter on `tag:` alone, as Gmail: the box is emptied, the vendor's form ends a search in force, and All Mail shows.
function onEnter(e: KeyboardEvent): void {
  if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;

  const field = loneTagField(e.target);
  // A highlighted row of the suggestion list takes the Enter.
  if (!field || field.getAttribute('aria-activedescendant')) return;

  setText(field, '');
  // After this event: the form's submit, which ends a search in force, comes with it.
  setTimeout(() => afterSearchEnded(() => goTo?.('all')), 0);
}

// On the document, in the capture phase: before the handlers that React runs from its root.
if (typeof document !== 'undefined') {
  document.addEventListener('focusout', onFocusOut, true);
  document.addEventListener('keydown', onEnter, true);
}
