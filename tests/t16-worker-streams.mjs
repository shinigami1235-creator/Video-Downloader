// Instagram can fetch a chat video through its own service worker. Those requests belong
// to no tab, so the extension must still file them under the tab open on that site.
import { chromium } from 'playwright';
import { mkdtempSync } from 'node:fs';
const ext = new URL('../extension/', import.meta.url).pathname;
const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
const ok = (c, m) => (c ? console.log('ok', m) : fail(m));

const ctx = await chromium.launchPersistentContext(mkdtempSync('/tmp/ytd-ext-'), {
  executablePath: '/opt/pw-browsers/chromium',
  headless: false,
  args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-proxy-server'],
});
const worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
const id = worker.url().split('/')[2];
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:8099/meta-sw.html');
await page.evaluate(() => window.loaded);
const viaWorker = await page.evaluate(() => !!navigator.serviceWorker.controller);
ok(viaWorker, 'the page fetched through its own worker');
await page.waitForTimeout(800);
const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ url: 'http://127.0.0.1:8099/meta-sw.html' }))[0].id);
const popup = await ctx.newPage();
await popup.goto(`chrome-extension://${id}/popup.html?tab=${tabId}`);
await popup.waitForFunction(() => !document.querySelector('#pick').hidden || /No video/.test(document.querySelector('#msg').textContent), null, { timeout: 10000 });
const rows = await popup.$$eval('#list li', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
console.log('popup rows:', rows);
ok(rows.length === 2 && /Video with its sound/.test(rows[0]), 'the worker-fetched video is listed once, with its sound');
await popup.waitForFunction(() => [...document.querySelectorAll('#list .thumb video')].some((v) => v.readyState >= 2), null, { timeout: 10000 }).catch(() => {});
const frames = await popup.$$eval('#list .thumb video', (l) => l.map((v) => ({ w: v.videoWidth, ready: v.readyState })));
console.log('previews:', frames);
ok(frames.length === 1 && frames[0].w > 0, 'the video row shows a frame from its file, the sound row shows none');
await popup.setViewportSize({ width: 400, height: 360 });
await popup.screenshot({ path: new URL('./shots/91-previews.png', import.meta.url).pathname });
await ctx.close();
