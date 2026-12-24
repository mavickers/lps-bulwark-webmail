// Single keys for plugins ("l", "Shift+L"): the rule, the switches and the
// context a plugin's handler gets. Called from lib/plugin-sandbox/shortcuts.ts,
// which passes its own parsed key and reserved list, so neither is copied here.

import { isEditableEventTarget, isKeyboardLayerOpen, shortcutKey } from '@/lib/keyboard';
import { idsFromSelectionKeys } from '@/lib/plugin-mail-hooks';
import { pluginHasPermission } from '@/lib/plugin-sandbox/permissions';
import { useEmailStore } from '@/stores/email-store';
import { usePluginStore } from '@/stores/plugin-store';
import { usePolicyStore } from '@/stores/policy-store';
import { useSettingsStore } from '@/stores/settings-store';

/** The vendor's parsed key (NormalisedCombo in shortcuts.ts). */
export interface ParsedKey {
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
  key: string;
}

export type KeyRefusal = 'unparsed' | 'reserved' | 'not-allowed' | 'taken';

/** The states a key's condition can name. The key is the plugin's only in one of its states. */
export const KEY_STATES = ['message-open', 'rows-selected'] as const;
export type KeyState = (typeof KEY_STATES)[number];
/** One state, or a list of which one must hold. Kept as the plugin gave it. */
export type KeyCondition = KeyState | KeyState[];

/** What registration decided for one plugin key; the help popup reads these. */
export interface PluginKeyRecord {
  pluginId: string;
  shortcutId: string;
  keys: string;
  label: string;
  single: boolean;
  refused: KeyRefusal | null;
  /** The state or states the key is limited to; null for a key that takes its letter in every state. */
  condition: KeyCondition | null;
  combo: ParsedKey | null;
}

/** What a single key's handler receives as its one argument. Plain data only. */
export interface PluginKeyContext {
  layerOpen: boolean;
  path: string;
  selectedEmailIds: string[];
  openEmailId: string | null;
}

interface DeclaredKey {
  id: string;
  keys: string;
  label: string;
}

// By plugin id and shortcut id: a plugin that loads twice records once.
const records = new Map<string, PluginKeyRecord>();
// Conditions set in a plugin's `activate`, which runs before its keys register; registration moves each to its record.
const pendingConditions = new Map<string, { pluginId: string; state: KeyCondition }>();
// Whether each state holds now; the page that owns a state sets it.
const stateNow: Record<KeyState, boolean> = { 'message-open': false, 'rows-selected': false };
// The vendor's Mail keys `g` then a letter (go to a folder), copied from hooks/use-keyboard-shortcuts.ts (GO_TO_KEYS, GO_TO_SEQUENCE_MS).
// The second key stays with the app, or a plugin key on one of these letters would end the sequence.
export const GO_TO_LETTERS = new Set(['i', 's', 'n', 'd', 'a']);
export const GO_TO_MS = 1500;
// The first key of a sequence: the vendor's `g`, or our `*` (the keys that tick rows, as Gmail's), which the vendor does not use.
type FirstKey = 'g' | '*';
let goKey: { key: FirstKey; at: number } | null = null;
// Until when the keys after a sequence are held; the longest wait for a plugin's call.
const KEY_HOLD_MS = 1000;
let heldUntil = 0;
// A state that is worked out at the key press, because no page reports each of its changes.
const stateChecks: Partial<Record<KeyState, () => boolean>> = {};

/** One printable character, with or without Shift, that the vendor does not reserve. */
export function isSingleKey(combo: ParsedKey | null, reserved: ReadonlySet<string>): boolean {
  if (!combo || combo.ctrl || combo.alt || combo.meta) return false;

  return [...combo.key].length === 1 && combo.key.trim() !== '' && !reserved.has(combo.key);
}

// A key declared as "g t" or "* a": the letter after a plain `g` or after `*`, within the vendor's wait for `g`.
// The vendor's parser leaves it as one key name. `*` is declared without Shift, whatever the keyboard needs to type it.
const SEQUENCE = /^([g*]) ([a-z])$/;

/** The two keys of a key declared as `g` or `*` then a letter; null for every other key. */
export function sequenceOf(combo: ParsedKey | null): { first: FirstKey; letter: string } | null {
  if (!combo || combo.ctrl || combo.alt || combo.meta || combo.shift) return null;

  const found = SEQUENCE.exec(combo.key);

  return found ? { first: found[1] as FirstKey, letter: found[2] } : null;
}

/** The second letter of a key declared as a sequence; null for every other key. */
export function sequenceLetter(combo: ParsedKey | null): string | null {
  return sequenceOf(combo)?.letter ?? null;
}

// A key without a modifier: one character, or a sequence. Both follow the two switches and get the context.
function isBareKey(combo: ParsedKey | null, reserved: ReadonlySet<string>): boolean {
  return isSingleKey(combo, reserved) || sequenceLetter(combo) !== null;
}

/** Registration: whether the key is accepted (the vendor's rule or a single key). Records the verdict. */
export function checkPluginKey(
  pluginId: string,
  sc: DeclaredKey,
  combo: ParsedKey | null,
  reserved: ReadonlySet<string>,
  vendorAllows: boolean,
): boolean {
  const single = isBareKey(combo, reserved);
  const accepted = !!combo && (vendorAllows || single);
  const reason: KeyRefusal = !combo ? 'unparsed' : reserved.has(combo.key) ? 'reserved' : 'not-allowed';

  const id = `${pluginId}:${sc.id}`;
  const condition = pendingConditions.get(id)?.state ?? records.get(id)?.condition ?? null;

  pendingConditions.delete(id);
  records.set(id, { pluginId, shortcutId: sc.id, keys: sc.keys, label: sc.label, single, refused: accepted ? null : reason, condition, combo });

  return accepted;
}

/** `lps.setKeyCondition`: limits one of the plugin's keys to a state, or to a list of states. Throws on a name outside KEY_STATES. */
export function setKeyCondition(pluginId: string, shortcutId: unknown, state: unknown): void {
  if (typeof shortcutId !== 'string' || shortcutId === '') throw new Error('lps.setKeyCondition: the key id must be a string');
  const states = Array.isArray(state) ? state : [state];
  const unknown = states.findIndex((s) => !KEY_STATES.includes(s as KeyState));
  if (unknown !== -1) throw new Error(`lps.setKeyCondition: unknown state "${String(states[unknown])}"`);
  if (states.length === 0 || states.length !== new Set(states).size) throw new Error('lps.setKeyCondition: the list of states is empty or names a state twice');

  const id = `${pluginId}:${shortcutId}`;
  const record = records.get(id);

  if (record) record.condition = state as KeyCondition;
  else pendingConditions.set(id, { pluginId, state: state as KeyCondition });
}

/** The page that owns a state reports whether it holds. */
export function setKeyState(state: KeyState, holds: boolean): void {
  stateNow[state] = holds;
}

/** A state that is asked for at each key press; null takes the question back. */
export function setKeyStateCheck(state: KeyState, check: (() => boolean) | null): void {
  if (check) stateChecks[state] = check;
  else delete stateChecks[state];
}

function sameKey(a: ParsedKey, b: ParsedKey): boolean {
  return a.key === b.key && a.shift === b.shift && a.alt === b.alt && (a.ctrl || a.meta) === (b.ctrl || b.meta);
}

// A condition whose key id no registered key has: the plugin renamed the key, which then has no condition.
function warnUnusedConditions(): void {
  for (const [id, pending] of pendingConditions) {
    if (![...records.values()].some((r) => r.pluginId === pending.pluginId)) continue;

    pendingConditions.delete(id);
    console.warn(`[lps plugin keys] the condition "${pending.state}" names the key "${id}", which is not registered`);
  }
}

// By the parsed key, because the key press has no key id. Only one accepted record holds a key.
function conditionFails(combo: ParsedKey): boolean {
  if (pendingConditions.size > 0) warnUnusedConditions();

  for (const record of records.values()) {
    if (record.refused || !record.condition || !record.combo || !sameKey(record.combo, combo)) continue;

    return ![record.condition].flat().some((state) => stateChecks[state]?.() ?? stateNow[state]);
  }

  return false;
}

/** Registration: another plugin registered this key first. */
export function markPluginKeyTaken(pluginId: string, shortcutId: string): void {
  const record = records.get(`${pluginId}:${shortcutId}`);
  if (record) record.refused = 'taken';
}

/** Unload: drops what the plugin's registration recorded. */
export function forgetPluginKeys(pluginId: string): void {
  // The conditions go with the records. A pending one stays: it belongs to a load that has not registered yet.
  for (const [id, record] of records) if (record.pluginId === pluginId) records.delete(id);
}

/** Whether single keys work now: the admin switch and the user's own setting, read at each call. */
export function areSingleKeysOn(): boolean {
  // Read directly, not with isFeatureEnabled: a demo override does not turn this on.
  if (usePolicyStore.getState().policy.features.pluginSingleKeysEnabled !== true) return false;

  return useSettingsStore.getState().singleKeyShortcuts !== false;
}

// Follows the vendor's wait after a plain `g`: started, started again and ended by the same keys. The key that ends it is still seen by the plugin keys.
// The wait after `*` has the same rules; it starts only while a plugin has a key on it.
function noteGoKey(e: KeyboardEvent): void {
  // The vendor does nothing with these keys, so its wait goes on.
  if (isEditableEventTarget(e) || isKeyboardLayerOpen() || e.ctrlKey || e.metaKey || e.altKey) return;

  const seen = goKey;
  const key = shortcutKey(e);

  if (key === 'g' && !e.shiftKey && hasGoToKeys()) goKey = { key: 'g', at: Date.now() };
  // A held `*` neither starts the wait again nor ends it.
  else if (key === '*' && hasStarKeys()) goKey = e.repeat ? goKey : { key: '*', at: Date.now() };
  else if (seen) setTimeout(() => { if (goKey === seen) goKey = null; }, 0);
}

// Unlike `g`, in every layout: the vendor has no key on `*`.
function hasStarKeys(): boolean {
  return areSingleKeysOn() && [...records.values()].some((record) => !record.refused && sequenceOf(record.combo)?.first === '*');
}

// The vendor has the sequence only in the layout with the search bar on top.
function hasGoToKeys(): boolean {
  return useSettingsStore.getState().interfaceLayout === 'mountain-view';
}

if (typeof window !== 'undefined') {
  // The hold first: a held key starts no wait and reaches no binding.
  window.addEventListener('keydown', holdKey, true);
  window.addEventListener('keydown', noteGoKey, true);
}

function afterGoKey(first: FirstKey): boolean {
  return goKey !== null && goKey.key === first && Date.now() - goKey.at <= GO_TO_MS;
}

function isGoToLetter(combo: ParsedKey): boolean {
  if (!afterGoKey('g')) return false;

  return !combo.shift && !combo.ctrl && !combo.alt && !combo.meta && GO_TO_LETTERS.has(combo.key);
}

// After `g` or `*`, a letter that an accepted sequence of that first key ends with belongs to the sequence, not to the plain key on the same letter.
function isSequenceSecond(combo: ParsedKey): boolean {
  if (combo.ctrl || combo.alt || combo.meta) return false;

  return [...records.values()].some((record) => {
    const sequence = record.refused ? null : sequenceOf(record.combo);

    return !!sequence && sequence.letter === combo.key && afterGoKey(sequence.first) && (!combo.shift || sequence.first === '*');
  });
}

/** Key press: whether the event ends a declared sequence, `g` or `*` then this letter. The vendor's test knows single events only. */
export function matchesKeySequence(ev: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>, combo: ParsedKey): boolean {
  const sequence = sequenceOf(combo);
  if (!sequence || !afterGoKey(sequence.first) || ev.ctrlKey || ev.metaKey || ev.altKey) return false;
  // `*` is typed with Shift, which may still be down at the letter; without this the letter would be the app's key (`a` replies to all).
  if (ev.shiftKey && sequence.first !== '*') return false;
  if (shortcutKey(ev) !== sequence.letter) return false;

  // Its handler runs in the plugin's frame and acts a moment later. A letter typed in between would be a Mail key on the cursor row (`e` archives it).
  heldUntil = Date.now() + KEY_HOLD_MS;

  return true;
}

/** The plugin's call has arrived at the host: the keys after a sequence are no longer held. */
export function endKeyHold(): void {
  heldUntil = 0;
}

// Keys outside a field, while a sequence's handler is on its way: taken from the app and from the plugins, and lost.
function holdKey(e: KeyboardEvent): void {
  if (Date.now() >= heldUntil || e.ctrlKey || e.metaKey || e.altKey || isEditableEventTarget(e)) return;

  e.preventDefault();
  e.stopImmediatePropagation();
}

/** Key press: whether to pass over this binding. A single key is passed over while switched off, a key with a condition outside its state, the second key of a sequence. */
export function skipsPluginKey(combo: ParsedKey, reserved: ReadonlySet<string>): boolean {
  if (isBareKey(combo, reserved) && !areSingleKeysOn()) return true;
  if (isGoToLetter(combo) || isSequenceSecond(combo)) return true;

  return conditionFails(combo);
}

/** Key press: a held single key. The plugin still takes the key from the app, and its handler is not called again. */
export function holdsPluginKey(ev: Pick<KeyboardEvent, 'repeat'>, combo: ParsedKey, reserved: ReadonlySet<string>): boolean {
  return ev.repeat && isBareKey(combo, reserved);
}

function isDialogOpen(): boolean {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'))) {
    if (!el.closest('[hidden], [inert], [aria-hidden="true"]')) return true;
  }

  return false;
}

/** Key press: the arguments of the plugin's handler. A key with a modifier keeps the vendor's empty list. */
export function pluginKeyArgs(pluginId: string, combo: ParsedKey | null, reserved: ReadonlySet<string>, vendorContext?: object): unknown[] {
  if (!isBareKey(combo, reserved)) return vendorContext ? [vendorContext] : [];

  const mail = useEmailStore.getState();
  const plugin = usePluginStore.getState().plugins.find((p) => p.id === pluginId);
  // As the vendor's selection hook: message ids only for a plugin that may read mail.
  const readsMail = !!plugin && pluginHasPermission(plugin, 'email:read');
  const context: PluginKeyContext = {
    layerOpen: isKeyboardLayerOpen() || isDialogOpen(),
    path: window.location.pathname,
    selectedEmailIds: readsMail ? idsFromSelectionKeys(mail.selectedEmailKeys) : [],
    openEmailId: readsMail ? mail.selectedEmail?.id ?? null : null,
  };

  return [{ ...vendorContext, ...context }];
}

/** The recorded plugin keys, for the help popup. */
export function pluginKeyRecords(): PluginKeyRecord[] {
  return [...records.values()];
}
