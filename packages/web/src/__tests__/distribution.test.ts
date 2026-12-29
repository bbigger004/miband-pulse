import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppFooter, DONATE_URL } from '../components/AppFooter';
import { StatusBanners } from '../components/layout/StatusBanners';
import { AppUpdateAndPrivacyCard } from '../components/settings/AppUpdateAndPrivacyCard';
import { SettingsView } from '../components/SettingsView';
import { PulseApiClient } from '../lib/api';
import {
  checkForAppUpdate,
  getCachedUpdateResult,
  getCurrentAppVersion,
  type UpdateCheckResult,
} from '../lib/appUpdate';
import {
  isDonateEnabled,
  isSelfUpdateEnabled,
  isStoreManagedChannel,
  resolveDistributionChannel,
  setDistributionConfigOverrideForTests,
} from '../lib/distribution';
import { copy, SUPPORTED_LANGUAGES } from '../lib/i18n';
import {
  enterSamplePreview,
  exitSamplePreview,
  isSamplePreviewActive,
  registerLocalApiAdapter,
  type LocalApiAdapter,
} from '../lib/localAdapter';
import { PRIVACY_POLICY_URL, SUPPORT_URL, TERMS_OF_USE_URL } from '../lib/legalLinks';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

const SAMPLE_UPDATE: UpdateCheckResult = {
  currentVersion: '0.2.7',
  latest: {
    version: '0.3.0',
    tagName: 'v0.3.0',
    releaseUrl: 'https://github.com/chiehmin/miband-pulse/releases/tag/v0.3.0',
    apkUrl: 'https://github.com/chiehmin/miband-pulse/releases/download/v0.3.0/miband-pulse-0.3.0-android.apk',
    apkName: 'miband-pulse-0.3.0-android.apk',
    apkSizeBytes: 25_000_000,
    ipaUrl: 'https://github.com/chiehmin/miband-pulse/releases/download/v0.3.0/miband-pulse-0.3.0-ios-unsigned.ipa',
    ipaName: 'miband-pulse-0.3.0-ios-unsigned.ipa',
    ipaSizeBytes: 15_000_000,
    publishedAt: '2026-12-29T00:00:00Z',
    notes: 'Release notes',
  },
  hasUpdate: true,
  checkedAt: 1_700_000_000_000,
  fromCache: false,
};

function makeAdapter(platform: 'android' | 'ios'): LocalApiAdapter {
  return {
    mode: 'mobile',
    platform,
    ping: async () => ({
      ok: true,
      service: 'miband-pulse',
      authRequired: false,
      hasPasswordAuth: false,
      authenticated: true,
      multiUser: false,
      userCount: 1,
      user: null,
    }),
    request: async () => ({}) as never,
    getAppVersion: async () => '0.2.7',
  };
}

const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;

function installMemoryStorage(initial?: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => map.set(k, v),
      removeItem: (k: string) => map.delete(k),
    },
  });
  return map;
}

afterEach(() => {
  setDistributionConfigOverrideForTests(null);
  registerLocalApiAdapter(null);
  vi.unstubAllEnvs();
  if (prevStorage === undefined) {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  } else {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevStorage });
  }
});

describe('distribution channel gating (Play Store / App Store / Sideload / Web)', () => {
  it('resolves channels from env or native runtime and fails closed on unknown values', () => {
    expect(resolveDistributionChannel(undefined, true)).toBe('sideload');
    expect(resolveDistributionChannel(undefined, false)).toBe('web');
    expect(resolveDistributionChannel(null, true)).toBe('sideload');
    expect(resolveDistributionChannel('', true)).toBe('sideload');
    expect(resolveDistributionChannel('   ', false)).toBe('web');
    expect(resolveDistributionChannel('PlayStore', true)).toBe('playstore');
    expect(resolveDistributionChannel('  appstore ', true)).toBe('appstore');
    expect(resolveDistributionChannel('sideload', false)).toBe('sideload');
    expect(resolveDistributionChannel('web', true)).toBe('web');

    // Typos / unrecognized values must fail closed to 'disabled'
    const typoPlay = resolveDistributionChannel('play-store', true);
    const unknown = resolveDistributionChannel('fdroid', false);
    expect(typoPlay).toBe('disabled');
    expect(unknown).toBe('disabled');
    expect(isSelfUpdateEnabled(typoPlay, true)).toBe(false);
    expect(isDonateEnabled(typoPlay, false)).toBe(false);
    expect(isSelfUpdateEnabled(unknown, 'true')).toBe(false);
    expect(isDonateEnabled(unknown, 'false')).toBe(false);
  });

  it('disables both self-update and donations on playstore/appstore even if env flags try to override', () => {
    for (const channel of ['playstore', 'appstore'] as const) {
      expect(isStoreManagedChannel(channel)).toBe(true);
      expect(isSelfUpdateEnabled(channel)).toBe(false);
      expect(isSelfUpdateEnabled(channel, true)).toBe(false);
      expect(isSelfUpdateEnabled(channel, 'true')).toBe(false);
      expect(isDonateEnabled(channel)).toBe(false);
      expect(isDonateEnabled(channel, false)).toBe(false);
      expect(isDonateEnabled(channel, 'false')).toBe(false);
    }

    for (const channel of ['sideload', 'web'] as const) {
      expect(isStoreManagedChannel(channel)).toBe(false);
      expect(isSelfUpdateEnabled(channel)).toBe(true);
      expect(isSelfUpdateEnabled(channel, 'false')).toBe(false);
      expect(isSelfUpdateEnabled(channel, '0')).toBe(false);
      expect(isSelfUpdateEnabled(channel, 'off')).toBe(false);
      expect(isSelfUpdateEnabled(channel, 'no')).toBe(false);
      expect(isDonateEnabled(channel)).toBe(true);
      expect(isDonateEnabled(channel, 'true')).toBe(false);
      expect(isDonateEnabled(channel, '1')).toBe(false);
      expect(isDonateEnabled(channel, true)).toBe(false);
    }
  });

  it('disables self-update in Demo mode while keeping donations enabled on web Demo', () => {
    setDistributionConfigOverrideForTests({ channel: 'web', demoMode: true });
    expect(isSelfUpdateEnabled()).toBe(false);
    expect(isSelfUpdateEnabled('web', true)).toBe(false);
    expect(isDonateEnabled()).toBe(true);

    setDistributionConfigOverrideForTests({ channel: 'web', demoMode: true, hideDonate: 'true' });
    expect(isDonateEnabled()).toBe(false);
  });

  it('performs zero fetch calls and ignores cached updates on store builds while still reading current app version', async () => {
    installMemoryStorage({
      miband_pulse_update_cache_v2: JSON.stringify({
        checkedAt: 1_700_000_000_000,
        latest: SAMPLE_UPDATE.latest,
      }),
    });
    vi.stubEnv('VITE_APP_VERSION', '0.2.7');
    registerLocalApiAdapter(makeAdapter('android'));

    const fetchSpy = vi.fn<typeof fetch>();

    for (const channel of ['playstore', 'appstore', 'disabled'] as const) {
      setDistributionConfigOverrideForTests({ channel, isNative: true });
      expect(getCachedUpdateResult('0.2.7')).toBeNull();
      await expect(
        checkForAppUpdate({ force: true, fetchImpl: fetchSpy }),
      ).rejects.toThrow(/disabled/i);
      expect(await getCurrentAppVersion()).toBe('0.2.7');
    }
    expect(fetchSpy).not.toHaveBeenCalled();

    // Sideload keeps reading cached updates normally
    setDistributionConfigOverrideForTests({ channel: 'sideload', isNative: true });
    expect(getCachedUpdateResult('0.2.7')?.latest.version).toBe('0.3.0');
  });

  it('hides update controls, update banner, and PayPal donation UI on store builds while keeping current version visible in all locales', () => {
    installMemoryStorage();
    vi.stubEnv('VITE_APP_VERSION', '0.2.7');
    const api = new PulseApiClient('');

    for (const channel of ['playstore', 'appstore'] as const) {
      const platform = channel === 'playstore' ? 'android' : 'ios';
      const adapter = makeAdapter(platform);
      registerLocalApiAdapter(adapter);
      setDistributionConfigOverrideForTests({ channel, isNative: true });

      for (const { code: lang } of SUPPORTED_LANGUAGES) {
        const t = copy[lang];
        const cardHtml = renderToStaticMarkup(
          createElement(AppUpdateAndPrivacyCard, {
            lang,
            localAdapter: adapter,
            externalUpdateCheck: SAMPLE_UPDATE,
          }),
        );
        expect(cardHtml).toContain(t.appVersionSectionTitle);
        expect(cardHtml).toContain('data-testid="settings-privacy-policy-link"');
        expect(cardHtml).toContain(PRIVACY_POLICY_URL);
        expect(cardHtml).toContain(TERMS_OF_USE_URL);
        expect(cardHtml).toContain(SUPPORT_URL);
        expect(cardHtml).toContain('data-testid="settings-current-version"');
        expect(cardHtml).toContain('v0.2.7');
        expect(cardHtml).not.toContain(t.checkUpdateBtn);
        expect(cardHtml).not.toContain(t.updateSectionTitle);
        expect(cardHtml).not.toContain(t.updateCheckHintMobile);
        expect(cardHtml).not.toContain(t.releaseNotesLink);
        expect(cardHtml).not.toContain('releases/tag/v0.3.0');

        const bannerHtml = renderToStaticMarkup(
          createElement(StatusBanners, {
            lang,
            deferredInstallPrompt: null,
            onClearInstallPrompt: () => {},
            actionError: null,
            onDismissActionError: () => {},
            mobileSyncState: { syncing: false, phase: null, days: null },
            syncing: false,
            daySyncing: false,
            updateCheck: SAMPLE_UPDATE,
            updateBannerDismissed: false,
            onDismissUpdateBanner: () => {},
          }),
        );
        expect(bannerHtml).not.toContain('0.3.0');
        expect(bannerHtml).not.toContain(t.updateDownloadApkBtn);
        expect(bannerHtml).not.toContain(t.updateDownloadIpaBtn);

        const footerHtml = renderToStaticMarkup(createElement(AppFooter, { lang }));
        expect(footerHtml).not.toContain(DONATE_URL);
        expect(footerHtml).not.toContain('paypal.com');
        expect(footerHtml).not.toContain(t.supportTitle);

        const settingsHtml = renderToStaticMarkup(
          createElement(SettingsView, {
            lang,
            authRequired: false,
            api,
            currentUser: null,
            updateCheck: SAMPLE_UPDATE,
            onLock: () => {},
            onDataChanged: () => {},
            onChangeLang: () => {},
            onUserUpdated: () => {},
            onSessionTokenChanged: () => {},
            onUsersChanged: () => {},
          }),
        );
        expect(settingsHtml).toContain('data-testid="settings-current-version"');
        expect(settingsHtml).toContain('v0.2.7');
        expect(settingsHtml).not.toContain(t.checkUpdateBtn);
        expect(settingsHtml).not.toContain(t.supportTitle);
        expect(settingsHtml).not.toContain(t.supportBtn);
        expect(settingsHtml).not.toContain(DONATE_URL);
        expect(settingsHtml).not.toContain('paypal.com');
      }
    }
  });

  it('keeps update controls, update banner, and donation card visible on sideload builds', () => {
    installMemoryStorage();
    vi.stubEnv('VITE_APP_VERSION', '0.2.7');
    const adapter = makeAdapter('android');
    registerLocalApiAdapter(adapter);
    setDistributionConfigOverrideForTests({ channel: 'sideload', isNative: true });

    const t = copy['zh-TW'];
    const settingsHtml = renderToStaticMarkup(
      createElement(SettingsView, {
        lang: 'zh-TW',
        authRequired: false,
        api: new PulseApiClient(''),
        currentUser: null,
        updateCheck: SAMPLE_UPDATE,
        onLock: () => {},
        onDataChanged: () => {},
        onChangeLang: () => {},
        onUserUpdated: () => {},
        onSessionTokenChanged: () => {},
        onUsersChanged: () => {},
      }),
    );
    expect(settingsHtml).toContain('v0.2.7');
    expect(settingsHtml).toContain(t.checkUpdateBtn);
    expect(settingsHtml).toContain(t.supportTitle);
    expect(settingsHtml).toContain(DONATE_URL);

    const bannerHtml = renderToStaticMarkup(
      createElement(StatusBanners, {
        lang: 'zh-TW',
        deferredInstallPrompt: null,
        onClearInstallPrompt: () => {},
        actionError: null,
        onDismissActionError: () => {},
        mobileSyncState: { syncing: false, phase: null, days: null },
        syncing: false,
        daySyncing: false,
        updateCheck: SAMPLE_UPDATE,
        updateBannerDismissed: false,
        onDismissUpdateBanner: () => {},
      }),
    );
    expect(bannerHtml).toContain('0.3.0');
    expect(bannerHtml).toContain(t.updateDownloadApkBtn);
  });

  it('keeps Play Store & App Store build scripts and CI signed AAB contract in sync', () => {
    const rootPkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    const mobilePkg = JSON.parse(
      readFileSync(join(repoRoot, 'packages/mobile/package.json'), 'utf8'),
    ) as { scripts: Record<string, string> };

    expect(rootPkg.scripts['build:mobile:playstore']).toContain(
      'VITE_DISTRIBUTION_CHANNEL=playstore',
    );
    expect(rootPkg.scripts['build:mobile:appstore']).toContain(
      'VITE_DISTRIBUTION_CHANNEL=appstore',
    );
    expect(mobilePkg.scripts['build:playstore']).toContain('VITE_DISTRIBUTION_CHANNEL=playstore');
    expect(mobilePkg.scripts['build:appstore']).toContain('VITE_DISTRIBUTION_CHANNEL=appstore');

    const workflow = readFileSync(join(repoRoot, '.github/workflows/mobile.yml'), 'utf8');
    expect(workflow).toContain('playstore_release:');
    expect(workflow).toContain('npm run build:mobile:playstore');
    expect(workflow).toContain('VITE_DISTRIBUTION_CHANNEL: playstore');
    expect(workflow).toContain('./gradlew bundleRelease');
    expect(workflow).toContain('signing_mode }}" != "release-secret"');
    expect(workflow).toContain('name: miband-pulse-android-aab');
    expect(workflow).toContain('miband-pulse-${PLAYSTORE_ARTIFACT_VERSION}-playstore.aab');
    expect(workflow).toContain('Download Play Store AAB artifact');
    expect(workflow).toContain('inputs.playstore_release != true');
    expect(workflow).toContain('appstore_release:');
    expect(workflow).toContain('ios-appstore:');

    // iOS App Store compliance artifacts
    const privacyManifest = readFileSync(
      join(repoRoot, 'packages/mobile/ios/App/App/PrivacyInfo.xcprivacy'),
      'utf8',
    );
    expect(privacyManifest).toContain('NSPrivacyAccessedAPICategoryUserDefaults');
    expect(privacyManifest).toContain('CA92.1');
    expect(privacyManifest).toContain('NSPrivacyCollectedDataTypes');

    const pbxproj = readFileSync(
      join(repoRoot, 'packages/mobile/ios/App/App.xcodeproj/project.pbxproj'),
      'utf8',
    );
    expect(pbxproj).toContain('PrivacyInfo.xcprivacy in Resources');
    expect(pbxproj).toContain('TARGETED_DEVICE_FAMILY = 1;');
    expect(pbxproj).not.toContain('CODE_SIGN_IDENTITY = "iPhone Developer";');
    expect(pbxproj).toContain('"zh-Hant"');
    expect(pbxproj).toContain('"zh-Hans"');

    const exportOptions = readFileSync(
      join(repoRoot, 'packages/mobile/ios/App/ExportOptions.AppStore.plist'),
      'utf8',
    );
    expect(exportOptions).toContain('<string>app-store-connect</string>');

    for (const rel of [
      'site/privacy.html',
      'site/terms.html',
      'site/support.html',
      'docs/ios-appstore.md',
      'docs/android-playstore.md',
      'scripts/upload-play-internal.mjs',
      'scripts/generate-store-assets.mjs',
    ]) {
      expect(existsSync(join(repoRoot, rel)), `missing ${rel}`).toBe(true);
    }

    const tfWorkflow = readFileSync(
      join(repoRoot, '.github/workflows/testflight-nightly.yml'),
      'utf8',
    );
    expect(tfWorkflow).toContain('cancel-in-progress: true');
    expect(tfWorkflow).toContain("vars.AUTO_TESTFLIGHT_NIGHTLY == 'true'");
    expect(tfWorkflow).toContain('npm run build:mobile:appstore');
    expect(tfWorkflow).toContain('App.xcworkspace');
    expect(tfWorkflow).toContain('AuthKey_*.p8');

    const playWorkflow = readFileSync(
      join(repoRoot, '.github/workflows/playstore-nightly.yml'),
      'utf8',
    );
    expect(playWorkflow).toContain('cancel-in-progress: true');
    expect(playWorkflow).toContain("vars.AUTO_PLAYSTORE_NIGHTLY == 'true'");
    expect(playWorkflow).toContain('scripts/upload-play-internal.mjs');
    expect(playWorkflow).toContain('--package-name "dev.cmwang.mibandpulse"');
    expect(playWorkflow).toContain('--track "internal"');
  });

  it('enters and exits in-app sample preview without mutating the underlying native adapter', async () => {
    const realAdapter = makeAdapter('ios');
    registerLocalApiAdapter(realAdapter);
    expect(isSamplePreviewActive()).toBe(false);

    expect(await enterSamplePreview()).toBe(true);
    expect(isSamplePreviewActive()).toBe(true);
    expect(isSelfUpdateEnabled('sideload')).toBe(false);

    expect(exitSamplePreview()).toBe(true);
    expect(isSamplePreviewActive()).toBe(false);
    expect(isSelfUpdateEnabled('sideload')).toBe(true);
  });
});
