#!/usr/bin/env node
// Generates store-ready opaque PNG visual assets for Google Play Store & Apple App Store
// using Headless Chrome CDP (zero external npm dependencies, zero alpha channel).
//
// Outputs:
//   docs/screenshots/playstore/app-icon-512.png                 (512x512 full-bleed opaque)
//   docs/screenshots/playstore/feature-graphic-1024x500.png     (1024x500 zh-TW)
//   docs/screenshots/playstore/feature-graphic-en-1024x500.png  (1024x500 en-US)
//   docs/screenshots/playstore/phone/01..05-*.png               (828x1600 zh-TW, ratio < 2:1)
//   docs/screenshots/playstore/phone-en/01..05-*.png            (828x1600 en-US, ratio < 2:1)
//   docs/screenshots/playstore/tablet/01..02-*.png              (1920x1200 zh-TW, 16:10)
//   docs/screenshots/appstore/iphone-6.9/01..05-*.png           (1320x2868 zh-TW, iPhone 6.9")
//   docs/screenshots/appstore/iphone-6.9-en/01..05-*.png        (1320x2868 en-US, iPhone 6.9")

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PLAY_DIR = join(ROOT, 'docs/screenshots/playstore');
const IOS_DIR = join(ROOT, 'docs/screenshots/appstore');

const args = new Set(process.argv.slice(2));
const onlyIos = args.has('--ios-only');
const onlyPlay = args.has('--playstore-only');
const doIos = !onlyPlay;
const doPlay = !onlyIos;

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) || null;
}

const CHROME = findChrome();
if (!CHROME) {
  console.error('Chrome/Chromium not found. Set CHROME_PATH or install Google Chrome.');
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function startStaticServer(distDir) {
  return new Promise((resolveServer) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      let rel = urlPath.replace(/^\/+/, '') || 'index.html';
      let filePath = join(distDir, rel);
      if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
        filePath = join(distDir, 'index.html');
      }
      res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
      res.end(readFileSync(filePath));
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolveServer({ server, port: addr.port });
    });
  });
}

async function waitForDebugger(port, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch {}
    await sleep(120);
  }
  throw new Error('Chrome debugger timeout');
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: res, reject: rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
  }
  send(method, params = {}) {
    return new Promise((res, rej) => {
      const id = ++this.id;
      this.pending.set(id, { resolve: res, reject: rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

function ensureOpaquePng(filePath) {
  const info = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', '-g', 'hasAlpha', filePath], {
    encoding: 'utf8',
  });
  if (/hasAlpha:\s*yes/i.test(info)) {
    const tmp = `${filePath}.tmp.bmp`;
    execFileSync('sips', ['-s', 'format', 'bmp', filePath, '--out', tmp], { stdio: 'ignore' });
    execFileSync('sips', ['-s', 'format', 'png', tmp, '--out', filePath], { stdio: 'ignore' });
    rmSync(tmp, { force: true });
  }
  const finalInfo = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', '-g', 'hasAlpha', filePath], {
    encoding: 'utf8',
  });
  const width = Number(/pixelWidth:\s*(\d+)/.exec(finalInfo)?.[1] ?? 0);
  const height = Number(/pixelHeight:\s*(\d+)/.exec(finalInfo)?.[1] ?? 0);
  const alpha = /hasAlpha:\s*yes/i.test(finalInfo);
  return { width, height, alpha };
}

const fullBleedSvg = readFileSync(join(ROOT, 'packages/web/public/icon.svg'), 'utf8').replace(/rx="116"/g, 'rx="0"');

async function captureAppView(cdp, { baseUrl, lang, tab, preview, theme, width, height, dpr, mobile, scrollY = 0, outPath }) {
  const bg = theme === 'dark' ? { r: 9, g: 9, b: 11, a: 1 } : { r: 244, g: 244, b: 245, a: 1 };
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: dpr,
    mobile,
  });
  await cdp.send('Emulation.setDefaultBackgroundColorOverride', { color: bg });
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: theme },
      { name: 'prefers-reduced-motion', value: 'reduce' },
    ],
  });

  const params = new URLSearchParams({ tab, lang });
  if (preview) params.set('preview', preview);
  await cdp.send('Page.navigate', { url: `${baseUrl}/?${params.toString()}` });
  await sleep(700);

  await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      try {
        localStorage.setItem('miband_pulse_lang_v1', ${JSON.stringify(lang)});
        localStorage.setItem('miband_pulse_theme', ${JSON.stringify(theme)});
        localStorage.setItem('miband_pulse_theme_manual', '1');
      } catch {}
    })()`,
  });
  await cdp.send('Page.reload', { ignoreCache: true });
  await sleep(1600);

  // Strip web-demo-only DEMO pill & multi-user switcher so store screenshots match the standalone mobile app
  await cdp.send('Runtime.evaluate', {
    expression: `(() => {
      const style = document.createElement('style');
      style.textContent = \`
        header a[href="../"], header a[href="../../"] { display: none !important; }
        header button[aria-label*="member" i], header button[aria-label*="成員"], header button[aria-label*="成员"] { display: none !important; }
        * { animation-duration: 0s !important; transition-duration: 0s !important; }
      \`;
      document.head.appendChild(style);
      if (${JSON.stringify(tab)} === 'settings') {
        document.querySelectorAll('div, span').forEach((el) => {
          if (el.children.length === 0 && el.textContent && el.textContent.includes('(Demo)')) {
            el.textContent = el.textContent.replace(/\\s*\\(Demo\\)/g, '');
          }
        });
      }
      window.scrollTo(0, ${Number(scrollY) || 0});
    })()`,
  });
  await sleep(450);

  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', omitBackground: false });
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, Buffer.from(data, 'base64'));
  const st = ensureOpaquePng(outPath);
  console.log(`  ✓ ${outPath.slice(ROOT.length + 1)} (${st.width}×${st.height}, alpha=${st.alpha ? 'yes' : 'no'})`);
  return outPath;
}

function buildFeatureGraphicHtml({ locale, frontPng, backPng }) {
  const isEn = locale === 'en';
  const badge = isEn ? 'FREE · OPEN SOURCE · ZERO ADS' : '免費開源 · 零廣告免訂閱';
  const headline = isEn ? 'Recovery, HRV &amp; Strain<br/>for Your Mi Band' : '小米手環專屬<br/>恢復度、HRV 與負荷分析';
  const sub = isEn
    ? '60-day baseline · Health Monitor Radar · VO₂ Max · On-device privacy'
    : '60 天個人基準 · 身體異常雷達 · VO₂ Max · 本機加密儲存';
  const pills = isEn
    ? ['Overnight HRV', 'Health Radar', 'On-Device Only']
    : ['夜間 HRV', '異常雷達', '本機直連儲存'];

  const frontUri = `data:image/png;base64,${readFileSync(frontPng).toString('base64')}`;
  const backUri = `data:image/png;base64,${readFileSync(backPng).toString('base64')}`;

  return `<!doctype html><html><head><meta charset="utf-8" /><style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      width: 1024px; height: 500px; overflow: hidden;
      background:
        radial-gradient(circle at 18% 20%, rgba(52, 211, 153, 0.24), transparent 46%),
        radial-gradient(circle at 82% 78%, rgba(34, 211, 238, 0.22), transparent 50%),
        linear-gradient(135deg, #09090b 0%, #111827 55%, #09090b 100%);
      color: #f4f4f5;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang TC", "Noto Sans TC", "Segoe UI", sans-serif;
      display: flex; align-items: center; justify-content: space-between;
      padding: 0 54px; position: relative;
    }
    .grid {
      position: absolute; inset: 0;
      background-image:
        linear-gradient(rgba(148, 163, 184, 0.05) 1px, transparent 1px),
        linear-gradient(90deg, rgba(148, 163, 184, 0.05) 1px, transparent 1px);
      background-size: 32px 32px;
      mask-image: linear-gradient(90deg, rgba(0,0,0,0.8), rgba(0,0,0,0.2));
    }
    .left { position: relative; z-index: 2; width: 510px; display: flex; flex-direction: column; gap: 18px; }
    .brand-row { display: flex; align-items: center; gap: 14px; }
    .icon-box {
      width: 56px; height: 56px; border-radius: 14px; overflow: hidden;
      border: 1px solid rgba(255,255,255,0.14); box-shadow: 0 12px 30px rgba(0,0,0,0.5); flex-shrink: 0;
    }
    .brand-name { font-size: 28px; font-weight: 800; letter-spacing: -0.02em; color: #fff; }
    .badge { display: inline-block; margin-top: 2px; font-size: 12px; font-weight: 700; letter-spacing: 0.08em; color: #34d399; }
    h1 { font-size: ${isEn ? '36px' : '40px'}; font-weight: 800; line-height: 1.22; letter-spacing: -0.02em; }
    .sub { font-size: ${isEn ? '15.5px' : '16.5px'}; line-height: 1.5; color: #d4d4d8; }
    .pills { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 4px; }
    .pill {
      font-size: 13px; font-weight: 600; color: #e4e4e7;
      background: rgba(24, 24, 27, 0.78); border: 1px solid rgba(52, 211, 153, 0.35);
      padding: 7px 14px; border-radius: 999px;
    }
    .right { position: relative; z-index: 2; width: 400px; height: 500px; display: flex; align-items: center; justify-content: center; }
    .phone {
      position: absolute; border-radius: 26px; overflow: hidden;
      border: 5px solid #27272a; background: #09090b; box-shadow: 0 24px 60px rgba(0,0,0,0.7);
    }
    .phone img { display: block; width: 100%; height: auto; }
    .phone-back { width: 214px; height: 416px; left: 4px; top: 52px; transform: rotate(-4deg); opacity: 0.95; }
    .phone-front { width: 230px; height: 446px; right: 0; top: 28px; transform: rotate(2.5deg); border-color: #3f3f46; }
  </style></head><body>
    <div class="grid"></div>
    <div class="left">
      <div class="brand-row">
        <div class="icon-box">${fullBleedSvg.replace('<svg ', '<svg width="56" height="56" style="display:block;" ')}</div>
        <div><div class="brand-name">MiBand Pulse</div><div class="badge">${badge}</div></div>
      </div>
      <h1>${headline}</h1>
      <p class="sub">${sub}</p>
      <div class="pills">${pills.map((p) => `<span class="pill">${p}</span>`).join('')}</div>
    </div>
    <div class="right">
      <div class="phone phone-back"><img src="${backUri}" alt="" /></div>
      <div class="phone phone-front"><img src="${frontUri}" alt="" /></div>
    </div>
  </body></html>`;
}

async function renderHtmlToPng(cdp, html, width, height, outPath) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 9, g: 9, b: 11, a: 1 } });
  const { frameTree } = await cdp.send('Page.getFrameTree');
  await cdp.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
  await sleep(250);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', omitBackground: false });
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, Buffer.from(data, 'base64'));
  const st = ensureOpaquePng(outPath);
  console.log(`  ✓ ${outPath.slice(ROOT.length + 1)} (${st.width}×${st.height}, alpha=${st.alpha ? 'yes' : 'no'})`);
}

const tempDist = mkdtempSync(join(tmpdir(), 'miband-store-dist-'));
const tempProfile = mkdtempSync(join(tmpdir(), 'miband-store-chrome-'));

console.log('1. Building App Store demo bundle into temp dir...');
const buildRes = spawnSync(
  'npx',
  ['vite', 'build'],
  {
    cwd: join(ROOT, 'packages/web'),
    env: {
      ...process.env,
      VITE_DEMO_MODE: 'true',
      VITE_DISTRIBUTION_CHANNEL: 'appstore',
      VITE_BASE_PATH: '/',
      VITE_OUT_DIR: tempDist,
    },
    stdio: 'inherit',
  },
);
if (buildRes.status !== 0) process.exit(buildRes.status ?? 1);

const { server, port: httpPort } = await startStaticServer(tempDist);
const baseUrl = `http://127.0.0.1:${httpPort}`;
const cdpPort = 9307;
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--force-color-profile=srgb',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${tempProfile}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const SCENARIOS = [
  { file: '01-today-dark.png', tab: 'today', theme: 'dark' },
  { file: '02-health-alert-dark.png', tab: 'today', preview: 'alert', theme: 'dark' },
  { file: '03-trends-light.png', tab: 'trends', theme: 'light' },
  { file: '04-activity-dark.png', tab: 'activity', theme: 'dark' },
  { file: '05-sleep-today-dark.png', tab: 'today', theme: 'dark', scrollY: 680 },
];

try {
  const target = await waitForDebugger(cdpPort);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  const cdp = new CDP(ws);
  await cdp.send('Page.enable');

  if (doPlay) {
    console.log('2. Generating Google Play Store assets...');
    const iconHtml = `<!doctype html><html><body style="margin:0;width:512px;height:512px;background:#09090b;overflow:hidden;display:grid;place-items:center;">${fullBleedSvg.replace('<svg ', '<svg width="512" height="512" style="display:block;" ')}</body></html>`;
    await renderHtmlToPng(cdp, iconHtml, 512, 512, join(PLAY_DIR, 'app-icon-512.png'));

    for (const [lang, subdir] of [['zh-TW', 'phone'], ['en', 'phone-en']]) {
      for (const sc of SCENARIOS) {
        await captureAppView(cdp, {
          baseUrl, lang, ...sc, width: 414, height: 736, dpr: 3, mobile: true,
          outPath: join(PLAY_DIR, subdir, sc.file),
        });
      }
    }

    await captureAppView(cdp, {
      baseUrl, lang: 'zh-TW', tab: 'today', theme: 'dark', width: 1280, height: 800, dpr: 1.5, mobile: false,
      outPath: join(PLAY_DIR, 'tablet/01-tablet-today-dark.png'),
    });
    await captureAppView(cdp, {
      baseUrl, lang: 'zh-TW', tab: 'trends', theme: 'light', width: 1280, height: 800, dpr: 1.5, mobile: false,
      outPath: join(PLAY_DIR, 'tablet/02-tablet-trends-light.png'),
    });

    await renderHtmlToPng(
      cdp,
      buildFeatureGraphicHtml({
        locale: 'zh-TW',
        frontPng: join(PLAY_DIR, 'phone/01-today-dark.png'),
        backPng: join(PLAY_DIR, 'phone/04-activity-dark.png'),
      }),
      1024, 500, join(PLAY_DIR, 'feature-graphic-1024x500.png'),
    );
    await renderHtmlToPng(
      cdp,
      buildFeatureGraphicHtml({
        locale: 'en',
        frontPng: join(PLAY_DIR, 'phone-en/01-today-dark.png'),
        backPng: join(PLAY_DIR, 'phone-en/04-activity-dark.png'),
      }),
      1024, 500, join(PLAY_DIR, 'feature-graphic-en-1024x500.png'),
    );
  }

  if (doIos) {
    console.log('3. Generating Apple App Store iPhone 6.3" (1206×2622, required) & 6.9" (1320×2868) screenshots...');
    for (const [lang, subdir] of [['zh-TW', 'iphone-6.3'], ['en', 'iphone-6.3-en']]) {
      for (const sc of SCENARIOS) {
        await captureAppView(cdp, {
          baseUrl, lang, ...sc, width: 402, height: 874, dpr: 3, mobile: true,
          outPath: join(IOS_DIR, subdir, sc.file),
        });
      }
    }
    for (const [lang, subdir] of [['zh-TW', 'iphone-6.9'], ['en', 'iphone-6.9-en']]) {
      for (const sc of SCENARIOS) {
        await captureAppView(cdp, {
          baseUrl, lang, ...sc, width: 440, height: 956, dpr: 3, mobile: true,
          outPath: join(IOS_DIR, subdir, sc.file),
        });
      }
    }
  }

  ws.close();
  console.log('Done!');
} finally {
  chrome.kill('SIGKILL');
  server.close();
  try { rmSync(tempDist, { recursive: true, force: true }); } catch {}
  try { rmSync(tempProfile, { recursive: true, force: true }); } catch {}
}
