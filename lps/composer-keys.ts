// Our keys of the composer. Called from the vendor's handleComposerKeyDown (components/email/email-composer.tsx),
// which runs only while the keyboard focus is inside the composer and not in a dialog or menu that it opened.

/** The modifier and key fields of a key press that the check reads. */
export interface ComposerKeyPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Cmd+Shift+D or Ctrl+Shift+D: the same as a click on the composer's trash button (as Gmail's key). */
export function isDiscardDraftKey(e: ComposerKeyPress): boolean {
  return (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'd';
}
