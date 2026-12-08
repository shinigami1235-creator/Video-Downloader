// Instagram and Facebook chat videos: the page loads the picture and the sound as two
// files in pieces. The extension must list it once as a video with its sound, and the app
// must save one MP4 holding that picture and that video's own sound.
import { chromium } from 'playwright';
import { mkdtempSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { isVideoRequest, isMetaSound, pairStreams, streamKind } from '../extension/common.js';
const ext = new URL('../extension/', import.meta.url).pathname;
const media = new URL('./media/', import.meta.url).pathname;
const DL = '/tmp/ytd-test/downloads';
const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
const ok = (c, m) => (c ? console.log('ok', m) : fail(m));

// test files: picture only, its sound at 550 Hz, and another video's sound at 880 Hz
const make = (out, args) => existsSync(media + out) || spawnSync('ffmpeg', ['-loglevel', 'error', '-y', ...args, media + out]);
make('meta-v.mp4', ['-f', 'lavfi', '-i', 'testsrc=size=360x640:rate=30', '-t', '20', '-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
make('meta-a.m4a', ['-f', 'lavfi', '-i', 'sine=frequency=550:duration=20', '-c:a', 'aac', '-b:a', '128k']);
make('meta-a2.m4a', ['-f', 'lavfi', '-i', 'sine=frequency=880:duration=20', '-c:a', 'aac', '-b:a', '128k']);

// 1. the rules on their own, with links shaped like Instagram's
const efg = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ig = (tag, id, extra = '') => `https://scontent.cdninstagram.com/o1/v/t16/f2/m69/AQx.mp4?efg=${efg({ vencode_tag: tag, video_id: id })}${extra}`;
ok(isVideoRequest(ig('dash_baseline_1_v1', 7, '&bytestart=0&byteend=999'), 'video/mp4', 300000), 'a picture piece with bytestart is kept');
ok(isVideoRequest(ig('dash_ln_heaac_vbr3_audio', 7, '&bytestart=0&byteend=999'), 'video/mp4', 60000), 'a sound piece labelled video/mp4 is kept');
ok(isMetaSound(ig('dash_ln_heaac_vbr3_audio', 7), 'video/mp4'), 'the sound is told from its vencode_tag');
ok(streamKind(ig('dash_baseline_1_v1', 7), 'video/mp4') === 'Video file', 'the picture reads as a video file');
ok(!isVideoRequest(ig('dash_baseline_1_v1', 7), 'image/jpeg', 300000), 'a picture file (jpeg) is left out');
ok(!isVideoRequest('https://example.com/seg-1.mp4?bytestart=0', 'video/mp4', 900000), 'pieces from other sites are still left out');
const paired = pairStreams([
  { url: ig('dash_baseline_1_v1', 7), kind: 'Video file', at: 100 },
  { url: ig('dash_ln_heaac_vbr3_audio', 8), kind: 'Sound', at: 101 },
  { url: ig('dash_ln_heaac_vbr3_audio', 7), kind: 'Sound', at: 500 },
]);
ok(paired.length === 2 && paired[0].audioUrl === ig('dash_ln_heaac_vbr3_audio', 7), 'the picture gets the sound with its own video id, not the nearest one');
ok(paired[1].kind === 'Audio file', "another video's sound is still offered on its own");

// 2. the whole way, from the page to the saved file
rmSync(DL, { recursive: true, force: true });
rmSync('/tmp/ytd-test/appdata/history.json', { force: true });
rmSync('/tmp/ytd-test/appdata/settings.json', { force: true });
await fetch('http://127.0.0.1:5174/api/test/state', { method: 'POST', body: JSON.stringify({ lastExtension: '' }) });
const ctx = await chromium.launchPersistentContext(mkdtempSync('/tmp/ytd-ext-'), {
  executablePath: '/opt/pw-browsers/chromium',
  headless: false,
  args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-proxy-server'],
  viewport: { width: 1000, height: 900 },
});
let [worker] = ctx.serviceWorkers();
if (!worker) worker = await ctx.waitForEvent('serviceworker');
const id = worker.url().split('/')[2];

const app = await ctx.newPage();
const errors = [];
app.on('pageerror', (e) => errors.push(String(e)));
await app.goto('http://localhost:5173/');
await app.waitForSelector('#linkInput');
await app.waitForTimeout(1000);

const page = await ctx.newPage();
await page.goto('http://127.0.0.1:8099/meta.html');
await page.evaluate(() => window.loaded);
await page.waitForTimeout(800);
const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ url: 'http://127.0.0.1:8099/meta.html' }))[0].id);
const popup = await ctx.newPage();
await popup.setViewportSize({ width: 400, height: 520 });
await popup.goto(`chrome-extension://${id}/popup.html?tab=${tabId}`);
await popup.waitForFunction(() => !document.querySelector('#pick').hidden || /No video/.test(document.querySelector('#msg').textContent), null, { timeout: 10000 });
const rows = await popup.$$eval('#list li', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
console.log('popup rows:', rows);
ok(rows.length === 2 && /Video with its sound/.test(rows[0]), 'the list shows the video once, with its sound');
await popup.screenshot({ path: new URL('./shots/90-chat-video.png', import.meta.url).pathname });
const ticked = await popup.$$eval('#list input[type=checkbox]', (l) => l.map((b) => b.checked));
ok(ticked[0] && ticked.slice(1).every((t) => !t), 'only the newest video is ticked');
// wait for the preview frame, which goes to the app with the video
await popup.waitForFunction(() => document.querySelector('#list .thumb video')?.readyState >= 2, null, { timeout: 10000 }).catch(() => {});
await popup.waitForTimeout(300);
// only the video, not the other video's sound
const boxes = await popup.$$('#list input[type=checkbox]');
for (const [i, b] of boxes.entries()) if (i > 0 && (await b.isChecked())) await b.uncheck();
await popup.click('#sendBtn');

await app.bringToFront();
await app.waitForSelector('#card:not([hidden])', { timeout: 30000 });
ok(/^data:image\/jpeg/.test(await app.getAttribute('#thumb', 'src')) && !(await app.$eval('#thumb', (t) => t.hidden)), "the app's card shows the frame the extension sent");
await app.click('#downloadBtn');
await app.waitForFunction(() => document.querySelectorAll('.item.done, .item.failed').length >= 1, null, { timeout: 120000 });
const status = await app.textContent('.item .status');
const files = existsSync(DL) ? readdirSync(DL) : [];
console.log('status:', status, 'files:', files);
const out = files.find((f) => f.endsWith('.mp4'));
ok(!!out, 'one MP4 was saved');
if (out) {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', `${DL}/${out}`], { encoding: 'utf8' }).stdout;
  ok(/video/.test(probe) && /audio/.test(probe), 'it holds the picture and the sound');
  // the sound is the 550 Hz one that belongs to this video, counted by zero crossings
  const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', `${DL}/${out}`, '-t', '1', '-f', 's16le', '-ac', '1', '-ar', '16000', '-'], { maxBuffer: 1e7 }).stdout;
  let cross = 0;
  for (let i = 2; i < raw.length; i += 2) if ((raw.readInt16LE(i - 2) < 0) !== (raw.readInt16LE(i) < 0)) cross++;
  console.log('sound is about', Math.round(cross / 2), 'Hz');
  ok(Math.abs(cross / 2 - 550) < 40, "and it is this video's own sound");
}
console.log('errors:', errors);
ok(!errors.length, 'no page errors');
await ctx.close();
