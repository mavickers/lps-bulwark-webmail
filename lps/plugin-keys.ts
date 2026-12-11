// Single keys for plugins ("l", "Shift+L"): the rule, the switches and the
// context a plugin's handler gets. Called from lib/plugin-sandbox/shortcuts.ts,
// which passes its own parsed key and reserved list, so neither is copied here.

import { isKeyboardLayerOpen } from '@/lib/keyboard';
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

/** What registration decided for one plugin key; the help popup reads these. */
export interface PluginKeyRecord {
  pluginId: string;
  shortcutId: string;
  keys: string;
  label: string;
  single: boolean;
  refused: KeyRefusal | null;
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

/** One printable character, with or without Shift, that the vendor does not reserve. */
export function isSingleKey(combo: ParsedKey | null, reserved: ReadonlySet<string>): boolean {
  if (!combo || combo.ctrl || combo.alt || combo.meta) return false;

  return [...combo.key].length === 1 && combo.key.trim() !== '' && !reserved.has(combo.key);
}

/** Registration: whether the key is accepted (the vendor's rule or a single key). Records the verdict. */
export function checkPluginKey(
  pluginId: string,
  sc: DeclaredKey,
  combo: ParsedKey | null,
  reserved: ReadonlySet<string>,
  vendorAllows: boolean,
): boolean {
  const single = isSingleKey(combo, reserved);
  const accepted = !!combo && (vendorAllows || single);
  const reason: KeyRefusal = !combo ? 'unparsed' : reserved.has(combo.key) ? 'reserved' : 'not-allowed';

  records.set(`${pluginId}:${sc.id}`, { pluginId, shortcutId: sc.id, keys: sc.keys, label: sc.label, single, refused: accepted ? null : reason });

  return accepted;
}

/** Registration: another plugin registered this key first. */
export function markPluginKeyTaken(pluginId: string, shortcutId: string): void {
  const record = records.get(`${pluginId}:${shortcutId}`);
  if (record) record.refused = 'taken';
}

/** Unload: drops what the plugin's registration recorded. */
export function forgetPluginKeys(pluginId: string): void {
  for (const [id, record] of records) if (record.pluginId === pluginId) records.delete(id);
}

/** Whether single keys work now: the admin switch and the user's own setting, read at each call. */
export function areSingleKeysOn(): boolean {
  // Read directly, not with isFeatureEnabled: a demo override does not turn this on.
  if (usePolicyStore.getState().policy.features.pluginSingleKeysEnabled !== true) return false;

  return useSettingsStore.getState().singleKeyShortcuts !== false;
}

/** Key press: whether to pass over this binding. A single key is passed over while switched off. */
export function skipsPluginKey(combo: ParsedKey, reserved: ReadonlySet<string>): boolean {
  return isSingleKey(combo, reserved) && !areSingleKeysOn();
}

/** Key press: a held single key. The plugin still takes the key from the app, and its handler is not called again. */
export function holdsPluginKey(ev: Pick<KeyboardEvent, 'repeat'>, combo: ParsedKey, reserved: ReadonlySet<string>): boolean {
  return ev.repeat && isSingleKey(combo, reserved);
}

function isDialogOpen(): boolean {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'))) {
    if (!el.closest('[hidden], [inert], [aria-hidden="true"]')) return true;
  }

  return false;
}

/** Key press: the arguments of the plugin's handler. A key with a modifier keeps the vendor's empty list. */
export function pluginKeyArgs(pluginId: string, combo: ParsedKey | null, reserved: ReadonlySet<string>): unknown[] {
  if (!isSingleKey(combo, reserved)) return [];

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

  return [context];
}

/** The recorded plugin keys, for the help popup. */
export function pluginKeyRecords(): PluginKeyRecord[] {
  return [...records.values()];
}
