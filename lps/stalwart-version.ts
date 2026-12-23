import { open } from 'fs/promises';

/** The file the Stalwart container writes `stalwart --version` to at start, mounted read-only here. */
export const STALWART_VERSION_FILE_ENV = 'LPS_STALWART_VERSION_FILE';

const MAX_BYTES = 64;
const VERSION = /^v?(\d{1,5}\.\d{1,5}\.\d{1,5}(?:[-+][0-9A-Za-z.-]{1,32})?)$/;

/**
 * The Stalwart version from that file, without a leading "v", or null: no
 * variable, no file, an unreadable or empty file, or text that is not a
 * version. Read on every call, so a Stalwart update shows without a restart.
 */
export async function readStalwartVersion(path = process.env[STALWART_VERSION_FILE_ENV]): Promise<string | null> {
  if (!path?.trim()) return null;

  try {
    const file = await open(path.trim(), 'r');

    try {
      const { bytesRead, buffer } = await file.read(Buffer.alloc(MAX_BYTES + 1), 0, MAX_BYTES + 1, 0);
      if (bytesRead > MAX_BYTES) return null;

      return VERSION.exec(buffer.toString('utf8', 0, bytesRead).trim())?.[1] ?? null;
    } finally {
      await file.close();
    }
  } catch {
    return null;
  }
}
