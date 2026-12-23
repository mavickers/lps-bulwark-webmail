"use client";

import { useEffect, useState } from 'react';
import { ExternalLink } from '@/components/icons';
import { apiFetch, getPathPrefix } from '@/lib/browser-navigation';
import { IS_LITE } from '@/lib/lite';

const STALWART_SOURCE_URL = 'https://github.com/stalwartlabs/stalwart';
const VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

/**
 * The mail server's row under the About card, drawn like the card's own
 * row: icon, name, version, source link. Draws nothing until the server
 * names a version, and nothing at all when it cannot.
 */
export function StalwartAbout() {
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    // Lite has no server of ours to ask.
    if (IS_LITE) return;

    let current = true;

    apiFetch('/api/lps/stalwart-version', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        const value: unknown = body?.version;
        if (current && typeof value === 'string' && VERSION.test(value)) setVersion(value);
      })
      .catch(() => undefined);

    return () => { current = false; };
  }, []);

  if (!version) return null;

  return (
    <div data-testid="settings-about-stalwart" className="px-3 py-2">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <img src={`${getPathPrefix()}/branding/lps-stalwart-mark.svg`} alt="Stalwart" className="w-7 h-7 shrink-0 object-contain" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-foreground truncate">Stalwart</p>
            <p className="text-[0.6875rem] text-muted-foreground truncate">v{version}</p>
          </div>
        </div>
        <a
          href={STALWART_SOURCE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 inline-flex items-center gap-1 text-[0.6875rem] text-muted-foreground hover:text-foreground transition-colors"
        >
          GitHub <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}
