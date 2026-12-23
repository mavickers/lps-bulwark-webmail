"use client";

import { usePluginStore } from '@/stores/plugin-store';
import info from './build-info.json';

const OURS = /^lps-/;
// What `git describe` gives the deploy script: the vendor's release, the count of commits after it, the commit.
const BUILD = /^[0-9A-Za-z_][0-9A-Za-z_.-]{0,127}$/;

/** The build as the deploy script wrote it into lps/build-info.json, or null: a dev copy, or text of another form. */
export function buildName(build: unknown = info.build): string | null {
  return typeof build === 'string' && BUILD.test(build) ? build : null;
}

/**
 * Our row under the About card, drawn like the card's own row: the build of the fork and the versions of our plugins.
 * The build is the image tag on TAPEHEAD. Draws nothing in a dev copy without plugins of ours.
 */
export function BuildAbout({ build = buildName() }: { build?: string | null }) {
  const plugins = usePluginStore((s) => s.plugins).filter((p) => OURS.test(p.id));
  if (!build && plugins.length === 0) return null;

  return (
    <div data-testid="settings-about-lps" className="px-3 py-2">
      <div className="flex items-center gap-3">
        <div className="w-7 h-7 shrink-0 rounded-md bg-muted flex items-center justify-center text-[0.5625rem] font-semibold text-muted-foreground">LPS</div>
        <div className="min-w-0">
          <p className="text-xs font-medium text-foreground truncate">LPS build</p>
          <p className="text-[0.6875rem] text-muted-foreground truncate">{build ?? 'dev copy'}</p>
          {plugins.map((p) => (
            <p key={p.id} className="text-[0.6875rem] text-muted-foreground truncate">{p.name} v{p.version}{p.enabled ? '' : ' (off)'}</p>
          ))}
        </div>
      </div>
    </div>
  );
}
