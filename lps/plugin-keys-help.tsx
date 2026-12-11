"use client";

// The "Plugins" section of the keyboard shortcuts help (`?`): one row for each
// key a plugin declared, with the reason when the key does not work.

import type { ComponentType } from "react";
import { usePluginStore } from "@/stores/plugin-store";
import { usePolicyStore } from "@/stores/policy-store";
import { useSettingsStore } from "@/stores/settings-store";
import { pluginKeyRecords, type KeyRefusal } from "./plugin-keys";

const REFUSALS: Record<KeyRefusal, string> = {
  unparsed: "not a key",
  reserved: "reserved for the app or the browser",
  modifier: "needs Alt, Ctrl+Shift or Ctrl+Alt",
  taken: "another plugin has this key",
};

interface PluginKeysHelpProps {
  /** The help's own row, so the section looks like the others. */
  Row: ComponentType<{ shortcutKey: string; description: string }>;
}

export function PluginKeysHelp({ Row }: PluginKeysHelpProps) {
  const plugins = usePluginStore((state) => state.plugins);
  const adminSwitch = usePolicyStore((state) => state.policy.features.pluginSingleKeysEnabled === true);
  const userSwitch = useSettingsStore((state) => state.singleKeyShortcuts !== false);
  const rows = pluginKeyRecords().flatMap((record) => {
    const plugin = plugins.find((p) => p.id === record.pluginId);
    if (!plugin?.enabled) return [];

    const off = record.single && !(adminSwitch && userSwitch);
    const note = record.refused ? REFUSALS[record.refused] : off ? "single keys are turned off" : null;

    return [{ id: `${record.pluginId}:${record.shortcutId}`, keys: record.keys, text: `${record.label} (${plugin.name})${note ? `: not active, ${note}` : ""}` }];
  });
  if (rows.length === 0) return null;

  return (
    <section className="md:col-span-2" data-testid="plugin-keys-help">
      <h3 className="text-sm font-semibold text-foreground mb-3">Plugins</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2">
        {rows.map((row) => <Row key={row.id} shortcutKey={row.keys} description={row.text} />)}
      </div>
    </section>
  );
}
