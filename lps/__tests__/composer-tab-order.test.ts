import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { composerTabTarget, useComposerTabOrder } from '@/lps/composer-tab-order';

// The vendor's standard composer: the row of Attach is between the subject and the text in the page.
const STANDARD = `
  <button id="before">before</button>
  <div id="root">
    <input id="to" />
    <input id="subject" />
    <div data-composer-bar="">
      <input id="file" type="file" hidden />
      <button id="attach">Attach</button>
      <button id="options">Options</button>
      <button id="skipped" tabindex="-1">roving</button>
    </div>
    <div data-composer-writing="">
      <div id="editor" contenteditable="true" tabindex="0"><p>text <a id="inner" href="https://example.com">link</a></p></div>
      <a id="signature" href="https://example.com">signature link</a>
    </div>
    REST
  </div>
  <button id="after">after</button>`;

function mount(html: string): HTMLElement {
  document.body.innerHTML = html;

  return document.getElementById('root')!;
}

const el = (id: string) => document.getElementById(id)!;
const step = (root: HTMLElement, from: string, backward = false) => composerTabTarget(root, el(from), backward)?.id ?? null;

describe('composerTabTarget', () => {
  beforeEach(() => {
    // jsdom draws nothing: every element but a hidden one counts as displayed.
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
      return (this.hidden ? [] : [{}]) as unknown as DOMRectList;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('goes subject, text, row, rest, and leaves the steps inside a part to the browser', () => {
    const root = mount(STANDARD.replace('REST', '<button id="remove">Remove attachment</button>'));

    expect(step(root, 'to')).toBeNull();
    expect(step(root, 'subject')).toBe('editor');
    expect(step(root, 'editor')).toBeNull();
    expect(step(root, 'signature')).toBe('attach');
    expect(step(root, 'attach')).toBeNull();
    expect(step(root, 'options')).toBe('remove');
    expect(step(root, 'remove')).toBeNull();
  });

  it('goes the same way backward', () => {
    const root = mount(STANDARD.replace('REST', '<button id="remove">Remove attachment</button>'));

    expect(step(root, 'remove', true)).toBe('options');
    expect(step(root, 'options', true)).toBeNull();
    expect(step(root, 'attach', true)).toBe('signature');
    expect(step(root, 'signature', true)).toBeNull();
    expect(step(root, 'editor', true)).toBe('subject');
    expect(step(root, 'to', true)).toBeNull();
  });

  it('counts a link inside the editor as the editor, and a button that is no Tab stop by its place', () => {
    const root = mount(STANDARD.replace('REST', '').replace('<a id="signature" href="https://example.com">signature link</a>', ''));

    expect(step(root, 'inner')).toBe('attach');
    expect(step(root, 'attach', true)).toBe('editor');
    expect(step(root, 'skipped')).toBe('after');
  });

  it('leaves the composer after the row when nothing follows the text', () => {
    const root = mount(STANDARD.replace('REST', ''));

    expect(step(root, 'options')).toBe('after');
    el('after').remove();
    expect(step(root, 'options')).toBe('before');
    el('before').remove();
    expect(step(root, 'options')).toBe('to');
  });

  it('changes nothing where the row is after the text or missing', () => {
    const root = mount('<div id="root"><input id="subject" /><div data-composer-writing=""><div id="editor" contenteditable="true" tabindex="0"></div></div><div data-composer-footer=""><button id="attach">Attach</button></div></div>');

    expect(step(root, 'subject')).toBeNull();
    expect(step(root, 'editor')).toBeNull();
    expect(step(root, 'attach', true)).toBeNull();
  });

  it('the hook moves the focus, and stands back when the editor or a menu took the key', () => {
    const root = mount(STANDARD.replace('REST', ''));
    const { unmount } = renderHook(() => useComposerTabOrder(root));
    const tab = (from: string, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true, ...init });

      el(from).focus();
      el(from).dispatchEvent(event);

      return event.defaultPrevented;
    };

    expect(tab('signature')).toBe(true);
    expect(document.activeElement?.id).toBe('attach');
    expect(tab('attach', { shiftKey: true })).toBe(true);
    expect(document.activeElement?.id).toBe('signature');

    // A list item: the editor indents it and cancels the key before the composer hears it.
    el('editor').addEventListener('keydown', (event) => event.preventDefault(), { once: true });
    el('signature').remove();
    tab('editor');
    expect(document.activeElement?.id).toBe('editor');

    // A vendor handler in React hears the key at the root of the app, above the composer, and acts on it.
    document.body.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
    tab('editor');
    expect(document.activeElement?.id).toBe('editor');

    // A key outside the composer is not ours.
    expect(tab('after')).toBe(false);

    el('options').setAttribute('role', 'menu');
    expect(tab('options')).toBe(false);

    unmount();
    expect(tab('editor')).toBe(false);
  });
});
