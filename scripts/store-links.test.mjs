import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NIGHTLY_SOURCE_URL, SOURCE_URL } from './generate-altstore-source.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=dev.cmwang.mibandpulse';
const NIGHTLY_APK_URL =
  'https://github.com/chiehmin/miband-pulse/releases/download/nightly/miband-pulse-nightly-android.apk';

const USER_FACING_FILES = [
  'site/index.html',
  'site/privacy.html',
  'site/terms.html',
  'site/support.html',
  'scripts/site-guides.mjs',
  'README.md',
  'README.zh-TW.md',
  'README.zh-CN.md',
];

describe('Store & AltStore distribution links across landing page and READMEs', () => {
  const siteHtml = readFileSync(join(root, 'site/index.html'), 'utf8');
  const siteSeoJs = readFileSync(join(root, 'scripts/site-seo.mjs'), 'utf8');
  const readmeEn = readFileSync(join(root, 'README.md'), 'utf8');
  const readmeZhTw = readFileSync(join(root, 'README.zh-TW.md'), 'utf8');
  const readmeZhCn = readFileSync(join(root, 'README.zh-CN.md'), 'utf8');

  it('links to the official Google Play Store listing across site/index.html, SEO metadata, and all READMEs', () => {
    expect(siteHtml).toContain(PLAY_STORE_URL);
    expect(siteSeoJs).toContain(PLAY_STORE_URL);
    expect(readmeEn).toContain(PLAY_STORE_URL);
    expect(readmeZhTw).toContain(PLAY_STORE_URL);
    expect(readmeZhCn).toContain(PLAY_STORE_URL);
  });

  it('keeps Obtainium removed from public site pages, SEO guides, and READMEs while preserving direct APK sideload links', () => {
    for (const relPath of USER_FACING_FILES) {
      const content = readFileSync(join(root, relPath), 'utf8');
      expect(content, `${relPath} must not reference Obtainium`).not.toMatch(/obtainium|imranr/i);
    }

    expect(siteHtml).toContain('id="android-apk-btn"');
    expect(siteHtml).toContain('__LATEST_APK_URL__');
    expect(siteHtml).toContain(NIGHTLY_APK_URL);
    expect(readmeEn).toContain(NIGHTLY_APK_URL);
    expect(readmeZhTw).toContain(NIGHTLY_APK_URL);
    expect(readmeZhCn).toContain(NIGHTLY_APK_URL);
  });

  it('leaves App Store external URL unset (Coming Soon) and omits private Play Internal testing links', () => {
    for (const relPath of ['site/index.html', 'README.md', 'README.zh-TW.md', 'README.zh-CN.md']) {
      const content = readFileSync(join(root, relPath), 'utf8');
      expect(content, `${relPath} should not include an App Store URL while Coming Soon`).not.toContain(
        'apps.apple.com',
      );
      expect(content, `${relPath} must not expose private Play Internal testing URL`).not.toContain(
        'play.google.com/apps/internaltest',
      );
    }
  });

  it('points all Stable and Nightly AltStore links to GitHub Pages HTTPS JSON endpoints (no 302 octet-stream)', () => {
    expect(siteHtml).toContain(`altstore://source?url=${encodeURIComponent(SOURCE_URL)}`);
    expect(siteHtml).toContain(`altstore://source?url=${encodeURIComponent(NIGHTLY_SOURCE_URL)}`);
    expect(siteHtml).not.toContain('releases/download/nightly/altstore-nightly-source.json');
    expect(readmeEn).toContain(NIGHTLY_SOURCE_URL);
    expect(readmeZhTw).toContain(NIGHTLY_SOURCE_URL);
    expect(readmeZhCn).toContain(NIGHTLY_SOURCE_URL);
    expect(readmeEn).not.toContain('releases/download/nightly/altstore-nightly-source.json');
    expect(readmeZhTw).not.toContain('releases/download/nightly/altstore-nightly-source.json');
    expect(readmeZhCn).not.toContain('releases/download/nightly/altstore-nightly-source.json');
  });
});
