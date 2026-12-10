// Renders the app icons from one SVG mark, for each web app, into apps/<app>/public.
// The mark: a house with a door and a brass nameplate window, the same in every app, on the app's own colour.
//
// Needs Playwright's Chromium. Run:
//   PLAYWRIGHT_MODULE=/path/to/node_modules/playwright-core/index.mjs CHROME_PATH=/path/to/chrome node scripts/render-icons.mjs
// (or with playwright installed in the repo: node scripts/render-icons.mjs)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const mod = process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href
  : 'playwright';
const { chromium } = await import(mod);

const APPS = {
  'resident-web': { bg: '#0f766e', house: '#ffffff', door: '#0f766e', window: '#e3a21a' },
  'admin-web': { bg: '#0a3a36', house: '#ffffff', door: '#0a3a36', window: '#e3a21a' },
  'provider-web': { bg: '#e3a21a', house: '#14201e', door: '#e3a21a', window: '#ffffff' },
};

/** 512x512. `rounded` gives the browser/desktop icon; full-bleed squares are for maskable and iOS. */
const svg = (
  { bg, house, door, window },
  rounded,
) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" ${rounded ? 'rx="112"' : ''} fill="${bg}"/>
  <path d="M256 132 L384 246 Q388 250 388 256 V370 Q388 386 372 386 H140 Q124 386 124 370 V256 Q124 250 128 246 Z"
        fill="${house}" stroke="${house}" stroke-width="16" stroke-linejoin="round"/>
  <rect x="222" y="290" width="68" height="96" rx="12" fill="${door}"/>
  <circle cx="256" cy="232" r="24" fill="${window}"/>
</svg>`;

// With playwright-core, point CHROME_PATH at an installed Chrome.
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
);
const page = await browser.newPage({ deviceScaleFactor: 1 });
async function render(markup, size, out, transparent) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${markup.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`,
  );
  await page.locator('svg').screenshot({ path: out, omitBackground: transparent });
}

for (const [app, colours] of Object.entries(APPS)) {
  const dir = path.join('apps', app, 'public');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'icon.svg'), svg(colours, true));
  await render(svg(colours, true), 192, path.join(dir, 'icon-192.png'), true);
  await render(svg(colours, true), 512, path.join(dir, 'icon-512.png'), true);
  await render(svg(colours, false), 512, path.join(dir, 'maskable-512.png'), false);
  await render(svg(colours, false), 180, path.join(dir, 'apple-touch-icon.png'), false);
  console.log(`icons written for ${app}`);
}
await browser.close();

// Each app's install page shows its sibling apps. Images must be same-origin (the CSP allows img-src 'self'),
// so every app gets a copy of every icon under /apps/.
const NAMES = { 'resident-web': 'amigo', 'admin-web': 'office', 'provider-web': 'jobs' };
for (const app of Object.keys(APPS)) {
  const dir = path.join('apps', app, 'public', 'apps');
  fs.mkdirSync(dir, { recursive: true });
  for (const [from, name] of Object.entries(NAMES)) {
    fs.copyFileSync(path.join('apps', from, 'public', 'icon.svg'), path.join(dir, `${name}.svg`));
  }
}
console.log('sibling icons copied');
