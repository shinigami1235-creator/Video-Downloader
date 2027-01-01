// GIPHY answers a video address with a web page when the request says it prefers web pages,
// which is what yt-dlp says by default. The download must come out as the video.
// Runs the real download list with the real yt-dlp and FFmpeg, with no app window:
//   YTDLP=path FFMPEG=path node tests/t19-web-page-instead.mjs
// Both default to the programs on the PATH. Add a link at the end to try a real site as well.
import http from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
const ok = (c, m) => (c ? console.log('ok', m) : fail(m));
const ffmpeg = process.env.FFMPEG || 'ffmpeg';
const root = mkdtempSync(join(tmpdir(), 'ytd-t19-'));
process.env.T19_ROOT = root;
const clip = join(root, 'clip-source.mp4');
spawnSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=d=2:s=320x240', '-pix_fmt', 'yuv420p', clip]);
const video = readFileSync(clip);

// /gif is a page naming /picky.mp4 as its video, and /picky.mp4 picks by the Accept header
// as GIPHY does. /plain.mp4 is an ordinary file.
const asked = [];
const server = http.createServer((req, res) => {
  asked.push(`${req.method} ${req.url}`);
  const page = req.url === '/gif' || (req.url === '/picky.mp4' && /text\/html/.test(req.headers.accept || ''));
  const body = page ? Buffer.from(`<!DOCTYPE html><html><head><title>Test gif</title><meta property="og:video" content="${site}/picky.mp4"></head><body>${'a page '.repeat(500)}</body></html>`) : video;
  res.writeHead(200, { 'content-type': page ? 'text/html' : 'video/mp4', 'content-length': body.length });
  res.end(req.method === 'HEAD' ? undefined : body);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const site = `http://127.0.0.1:${server.address().port}`;

const stub = fileURLToPath(new URL('./stubs/node-backend.js', import.meta.url));
const vite = await createServer({
  server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'silent',
  resolve: { alias: [{ find: /^\.\.\/backend\/(index|proc)\.js$/, replacement: stub }] },
});
const { tools } = await vite.ssrLoadModule('/src/engine/tools.js');
Object.assign(tools, { ytdlp: process.env.YTDLP || 'yt-dlp', ffmpeg });
const { Queue } = await vite.ssrLoadModule('/src/engine/queue.js');

let n = 0;
async function get(url, opts) {
  const folder = join(root, `save-${++n}`);
  mkdirSync(folder);
  const queue = new Queue({});
  const it = queue.add({ url, title: 'Test clip' }, { folder, ...opts });
  while (!['done', 'failed', 'cancelled'].includes(it.status)) await new Promise((r) => setTimeout(r, 50));
  const first = it.status === 'done' && it.files[0] && readFileSync(it.files[0]).subarray(4, 8).toString();
  return { it, good: it.status === 'done' && it.files.length === 1 && first === 'ftyp' };
}
const say = ({ it }) => `${it.status}${it.error ? ': ' + it.error : ''}`;

const links = [[`${site}/gif`, 'a site that sends a page first'], [`${site}/plain.mp4`, 'an ordinary video file'], ...process.argv.slice(2).map((l) => [l, l])];
const kinds = [{ type: 'video' }, { type: 'small', smallMB: 25 }];
await Promise.all(links.flatMap(([url, name]) => kinds.map(async (opts) => {
  const r = await get(url, opts);
  ok(r.good, `${name}, ${opts.type} (${say(r)})`);
})));
ok(asked.filter((a) => a === 'GET /plain.mp4').length <= 4, 'an ordinary file is not fetched a second time');
await vite.close();
server.close();
rmSync(root, { recursive: true, force: true });
