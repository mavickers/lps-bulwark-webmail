import { readFileSync } from 'fs';
import path from 'path';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { BuildAbout, buildName } from '@/lps/build-about';
import { usePluginStore } from '@/stores/plugin-store';

const plugin = (id: string, name: string, version: string, enabled = true) => ({ id, name, version, enabled }) as never;

beforeEach(() => usePluginStore.setState({ plugins: [] }));

describe('our row of Settings > About', () => {
  it('shows the build and the versions of our plugins, and no plugin of others', () => {
    usePluginStore.setState({ plugins: [plugin('lps-mail-keys', 'Mail keys', '1.5.0'), plugin('other', 'Other', '2.0.0'), plugin('lps-mail-tags', 'Mail tags', '1.0.0', false)] });
    render(<BuildAbout build="1.25.0-61-g2b6923bc4" />);

    expect(screen.getByText('LPS build')).toBeTruthy();
    expect(screen.getByText('1.25.0-61-g2b6923bc4')).toBeTruthy();
    expect(screen.getByText('Mail keys v1.5.0')).toBeTruthy();
    expect(screen.getByText('Mail tags v1.0.0 (off)')).toBeTruthy();
    expect(screen.queryByText(/Other/)).toBeNull();
  });

  it('names a dev copy when the build is not written and a plugin of ours is installed', () => {
    usePluginStore.setState({ plugins: [plugin('lps-mail-keys', 'Mail keys', '1.5.0')] });
    render(<BuildAbout build={null} />);

    expect(screen.getByText('dev copy')).toBeTruthy();
  });

  it('draws nothing without a build and without a plugin of ours', () => {
    const { container } = render(<BuildAbout build={null} />);

    expect(container.innerHTML).toBe('');
  });

  it('takes only text of the form of an image tag as the build', () => {
    expect(buildName('1.25.0-61-g2b6923bc4')).toBe('1.25.0-61-g2b6923bc4');
    expect(buildName('')).toBeNull();
    expect(buildName('<b>x</b>')).toBeNull();
    expect(buildName(7)).toBeNull();
  });

  // The deploy script replaces this file in the source it builds; a build number in the repository would show in every dev copy.
  it('the tracked file names no build, and the About page still draws the row', () => {
    expect(JSON.parse(readFileSync(path.resolve(__dirname, '../build-info.json'), 'utf8'))).toEqual({ build: '' });
    expect(readFileSync(path.resolve(__dirname, '../../components/settings/about-data-settings.tsx'), 'utf8')).toContain('<BuildAbout />');
  });
});
