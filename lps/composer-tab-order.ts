// The Tab order of the composer where the vendor draws the row of Attach above the text (every form but Mountain
// View's window): fields, text, the row, the rest. The page order has the row before the text, so Tab from the
// subject, which the vendor sends to the text, never stops on the row.
import { useEffect } from 'react';

const EDITABLE = '[contenteditable="true"], [contenteditable=""]';
const TABBABLE = `a[href], button, input, select, textarea, [tabindex], ${EDITABLE}`;
const BAR = '[data-composer-bar]';
const WRITING = '[data-composer-writing]';
const LAYER = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

/** Part of the composer, in the order Tab visits them. In the page the row is before the text. */
type Part = 'fields' | 'text' | 'row' | 'rest';
const ORDER: Part[] = ['fields', 'text', 'row', 'rest'];

function isTabbable(el: HTMLElement): boolean {
  if (el.tabIndex < 0 || (el as HTMLButtonElement).disabled) return false;
  // A link or an image inside the editor is text to edit, not a Tab stop.
  if (el.closest('[inert]') || el.parentElement?.closest(EDITABLE)) return false;

  return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
}

function tabbables(scope: ParentNode): HTMLElement[] {
  return Array.from(scope.querySelectorAll<HTMLElement>(TABBABLE)).filter(isTabbable);
}

function precedes(a: Node, b: Node): boolean {
  return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

function partOf(el: Node, bar: Element, writing: Element): Part {
  if (writing.contains(el)) return 'text';
  if (precedes(writing, el)) return 'rest';
  if (bar.contains(el) || precedes(bar, el)) return 'row';

  return 'fields';
}

/**
 * Where Tab (or Shift+Tab, `backward`) from `active` goes. Null: the browser's own step is already right, or the
 * composer has no row above its text. Only the step from the end of one part to the next differs from the page order.
 */
export function composerTabTarget(root: HTMLElement, focused: Element, backward: boolean): HTMLElement | null {
  const active = focused.closest(EDITABLE) ?? focused;
  const bar = root.querySelector(BAR);
  const writing = root.querySelector(WRITING);

  if (!bar || !writing || !precedes(bar, writing) || !root.contains(active)) return null;

  const all = tabbables(root);
  const parts = new Map<Part, HTMLElement[]>(ORDER.map((part) => [part, all.filter((el) => partOf(el, bar, writing) === part)]));
  const part = partOf(active, bar, writing);
  // A step inside a part is the page order. `active` itself may be no Tab stop (a toolbar button reached with the arrows).
  const ahead = (el: HTMLElement) => el !== active && !active.contains(el) && !el.contains(active) && (backward ? precedes(el, active) : precedes(active, el));

  if (parts.get(part)!.some(ahead)) return null;

  const filled = ORDER.filter((name) => name === part || parts.get(name)!.length > 0);
  const next = filled[filled.indexOf(part) + (backward ? -1 : 1)];

  if (next) return (backward ? parts.get(next)!.at(-1) : parts.get(next)![0]) ?? null;
  // The end of the order. Where the page order also leaves the composer here, the browser's step is right.
  if (!all.some(ahead)) return null;

  // Otherwise (forward from the row with nothing after the text) the page order would go back into the composer.
  const outside = tabbables(root.ownerDocument).filter((el) => !root.contains(el));

  if (backward) return outside.findLast((el) => precedes(el, root)) ?? outside.at(-1) ?? all.at(-1) ?? null;

  return outside.find((el) => precedes(root, el)) ?? outside[0] ?? all[0] ?? null;
}

/**
 * Applies composerTabTarget to the Tab key inside `root`. It listens on the window, so the editor and the vendor's
 * React handlers (which React runs at the root of the app) had the key first and cancelled it where they act on it.
 */
export function useComposerTabOrder(root: HTMLElement | null): void {
  useEffect(() => {
    if (!root) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (!(event.target instanceof Element) || !root.contains(event.target) || event.target.closest(LAYER)) return;

      const target = composerTabTarget(root, event.target, event.shiftKey);

      if (!target) return;

      event.preventDefault();
      target.focus();
    };

    const view = root.ownerDocument.defaultView;

    view?.addEventListener('keydown', onKeyDown);

    return () => view?.removeEventListener('keydown', onKeyDown);
  }, [root]);
}
