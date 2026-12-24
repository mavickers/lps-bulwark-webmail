import { describe, expect, it } from 'vitest';
import { isDiscardDraftKey, type ComposerKeyPress } from '@/lps/composer-keys';

const press = (over: Partial<ComposerKeyPress>): ComposerKeyPress => ({ key: 'd', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...over });

describe('isDiscardDraftKey', () => {
  it('accepts Cmd+Shift+D and Ctrl+Shift+D, with the letter in either case', () => {
    expect(isDiscardDraftKey(press({ metaKey: true, shiftKey: true, key: 'D' }))).toBe(true);
    expect(isDiscardDraftKey(press({ metaKey: true, shiftKey: true, key: 'd' }))).toBe(true);
    expect(isDiscardDraftKey(press({ ctrlKey: true, shiftKey: true, key: 'D' }))).toBe(true);
  });

  it('refuses the key without Shift, without Cmd or Ctrl, with Alt, and another letter', () => {
    expect(isDiscardDraftKey(press({ metaKey: true }))).toBe(false);
    expect(isDiscardDraftKey(press({ shiftKey: true, key: 'D' }))).toBe(false);
    expect(isDiscardDraftKey(press({ metaKey: true, shiftKey: true, altKey: true, key: 'D' }))).toBe(false);
    expect(isDiscardDraftKey(press({ metaKey: true, shiftKey: true, key: 'C' }))).toBe(false);
  });
});
