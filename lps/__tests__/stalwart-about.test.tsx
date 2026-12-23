import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StalwartAbout } from '@/lps/stalwart-about';

function answer(body: unknown, ok = true) {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body })));
}

afterEach(() => vi.unstubAllGlobals());

async function settled() {
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('the Stalwart row of Settings > About', () => {
  it('shows the name and the version like the Bulwark row', async () => {
    answer({ version: '1.3.2' });
    render(<StalwartAbout />);

    expect(await screen.findByText('v1.3.2')).toBeTruthy();
    expect(screen.getByText('Stalwart')).toBeTruthy();
    expect(screen.getByAltText('Stalwart').getAttribute('src')).toContain('/branding/lps-stalwart-mark.svg');
    expect(String(vi.mocked(fetch).mock.calls[0][0])).toContain('/api/lps/stalwart-version');
  });

  it.each([
    ['no version', { version: null }, true],
    ['text that is not a version', { version: '<b>x</b>' }, true],
    ['a refused request', { error: 'unauthenticated' }, false],
    ['a body that is not an object', null, true],
  ])('draws nothing for %s', async (_name, body, ok) => {
    answer(body, ok);
    const { container } = render(<StalwartAbout />);
    await settled();

    expect(container.innerHTML).toBe('');
  });

  it('draws nothing when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const { container } = render(<StalwartAbout />);
    await settled();

    expect(container.innerHTML).toBe('');
  });
});
