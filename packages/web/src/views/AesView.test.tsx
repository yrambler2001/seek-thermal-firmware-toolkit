/**
 * The Dump & decrypt & patch 3.x AES tab (`#/aes`), and what the Info tab's report shows for a 3.x / AES
 * camera (core's profiles/aes.ts). The camera state is the shared fake with the family set: no real
 * dump, bootloader or serial is here.
 */

import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { AES_TOOLKIT_LINKS, threeXFamilyOf } from '@seek-fw/core';
import { App } from '../App';
import { CameraReport } from '../components/CameraReport';
import { detectSupport } from '../lib/support';
import { ROUTE_HREF, ROUTE_LABEL } from '../lib/routing';
import { render } from '../test-helpers';
import { fakeDeviceState } from '../test-fixtures';

const READY = detectSupport({
  hasWebUsb: true,
  userAgent: 'Chrome',
  platform: 'MacIntel',
  maxTouchPoints: 0,
  isSecureContext: true,
  protocol: 'https:',
});

afterEach(() => {
  window.location.hash = '';
});

describe('the Dump & decrypt & patch 3.x AES tab', () => {
  it('is #/aes, holds the two links, and asks for no camera', () => {
    window.location.hash = '#/aes';
    const { container } = render(<App support={READY} />);
    act(() => {
      window.dispatchEvent(new Event('hashchange'));
    });
    expect(ROUTE_HREF.aes).toBe('#/aes');
    expect(ROUTE_LABEL.aes).toBe('Dump & decrypt & patch 3.x AES');
    const hrefs = [...container.querySelectorAll<HTMLAnchorElement>('main a[target="_blank"]')].map(
      (link) => link.getAttribute('href'),
    );
    expect(hrefs).toEqual([AES_TOOLKIT_LINKS.github, AES_TOOLKIT_LINKS.website]);
    expect(container.textContent).not.toContain('Connect device');
  });

  it('has a row in the Info tab’s tab guide', () => {
    window.location.hash = '#/';
    const { container } = render(<App support={READY} />);
    const row = [...container.querySelectorAll('tr')].find((tr) =>
      tr.querySelector('a[href="#/aes"]'),
    );
    expect(row?.textContent).toContain('Dump & decrypt & patch 3.x AES');
    expect(row?.textContent).toContain('3.x');
  });
});

describe('the Info report of a 3.x / AES camera', () => {
  it('shows the family AES and its reason, and no boot, key or slot panel', async () => {
    const base = await fakeDeviceState();
    const threeX = threeXFamilyOf({ firmwareVersion: '3.8.1.24', bootloaderEntropy: 7.978 });
    const { container } = render(<CameraReport state={{ ...base, threeX }} />);
    const text = container.textContent;
    expect(text).toContain('AES');
    expect(text).toContain('7.978 bits per byte');
    expect(text).toContain('are not checked on this family');
    expect(text).not.toContain('Key A');
    expect(text).not.toMatch(/Slots|cfg\[0\]|Upgrade target/);
  });
});
