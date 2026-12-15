import { describe, it, expect, vi } from 'vitest';
import { lpsRuntime } from '@/lps/plugin-api.runtime';

describe('lps plugin api, frame half', () => {
  it('refreshMail calls the host method with no arguments', async () => {
    const callApi = vi.fn(async () => undefined);

    await expect(lpsRuntime(callApi).refreshMail()).resolves.toBeUndefined();
    expect(callApi).toHaveBeenCalledWith('lps.refreshMail', []);
  });

  it('passes a host rejection on', async () => {
    const callApi = vi.fn(async () => { throw new Error('no'); });

    await expect(lpsRuntime(callApi).refreshMail()).rejects.toThrow('no');
  });
});
