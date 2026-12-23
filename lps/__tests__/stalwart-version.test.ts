import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { STALWART_VERSION_FILE_ENV, readStalwartVersion } from '@/lps/stalwart-version';

const dir = mkdtempSync(join(tmpdir(), 'lps-stalwart-version-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => vi.unstubAllEnvs());

function file(name: string, text: string) {
  const path = join(dir, name);
  writeFileSync(path, text);

  return path;
}

describe('readStalwartVersion', () => {
  it('reads what `stalwart --version` prints', async () => {
    expect(await readStalwartVersion(file('plain', '1.3.2\n'))).toBe('1.3.2');
  });

  it('drops a leading v and keeps a pre-release suffix', async () => {
    expect(await readStalwartVersion(file('v', 'v1.4.0-rc.1\n'))).toBe('1.4.0-rc.1');
  });

  it('reads the file again on each call', async () => {
    const path = file('update', '1.3.2\n');
    expect(await readStalwartVersion(path)).toBe('1.3.2');
    writeFileSync(path, '1.3.3\n');
    expect(await readStalwartVersion(path)).toBe('1.3.3');
  });

  it.each([
    ['an empty path', ''],
    ['a blank path', '  '],
    ['a missing file', join(dir, 'absent')],
    ['a folder', dir],
  ])('is null for %s', async (_name, path) => {
    expect(await readStalwartVersion(path)).toBeNull();
  });

  it.each([
    ['an empty file', ''],
    ['other text', 'error: no such option\n'],
    ['markup', '<b>1.3.2</b>'],
    ['two lines', '1.3.2\n1.3.3\n'],
  ])('is null for %s', async (name, text) => {
    expect(await readStalwartVersion(file(name.replace(/ /g, '-'), text))).toBeNull();
  });

  it('reads a file of 64 bytes and refuses one of 65', async () => {
    expect(await readStalwartVersion(file('at-cap', `1.3.2${'\n'.repeat(59)}`))).toBe('1.3.2');
    expect(await readStalwartVersion(file('over-cap', `1.3.2${'\n'.repeat(60)}`))).toBeNull();
  });

  it('takes the path from the variable, and is null without it', async () => {
    vi.stubEnv(STALWART_VERSION_FILE_ENV, file('from-env', '1.3.2\n'));
    expect(await readStalwartVersion()).toBe('1.3.2');
    vi.stubEnv(STALWART_VERSION_FILE_ENV, '');
    expect(await readStalwartVersion()).toBeNull();
  });

  it('is null for a file it may not read', async () => {
    const path = file('locked', '1.3.2\n');
    chmodSync(path, 0o000);
    if (process.getuid?.() === 0) return;

    expect(await readStalwartVersion(path)).toBeNull();
  });
});
