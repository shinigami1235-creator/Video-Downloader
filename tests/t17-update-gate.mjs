// yt-dlp replaced during a run breaks that run with "Error -3 while decompressing data".
// Runs must wait for an update, and an update must wait for runs already going.
import { createServer } from 'vite';
const stub = (f) => new URL(`./stubs/${f}`, import.meta.url).pathname;
const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
const ok = (c, m) => (c ? console.log('ok', m) : fail(m));

const vite = await createServer({
  server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent',
  resolve: { alias: [{ find: /^\.\.\/backend\/index\.js$/, replacement: stub('backend.js') }, { find: /^\.\.\/backend\/proc\.js$/, replacement: stub('proc.js') }] },
});
const tools = await vite.ssrLoadModule('/src/engine/tools.js');
const { log } = await vite.ssrLoadModule(stub('proc.js'));
const { runProcess } = await vite.ssrLoadModule(stub('proc.js'));
const look = () => tools.withYtdlp(() => runProcess('yt-dlp', ['-J', 'x']));

// 1. the app opens and updates; a link is looked up straight away
const up = tools.updateYtdlp();
await new Promise((r) => setTimeout(r, 100));
ok(tools.ytdlpUpdating(), 'the update is under way');
const r1 = await look().then(() => 'ok', (e) => e.tail?.[0]);
const u1 = await up;
ok(r1 === 'ok', `a look-up during the update waits and works (${r1})`);
ok(u1.updated && u1.version === '2026.12.12', 'the update finished and read the new version');
ok(log.indexOf('update end') < log.lastIndexOf('run start'), 'the look-up started after the update ended');

// 2. a download is running when the update starts
log.length = 0;
const dl = look().then(() => 'ok', (e) => e.tail?.[0]);
await new Promise((r) => setTimeout(r, 100));
ok(tools.ytdlpBusy(), 'yt-dlp counts as busy while it runs');
const u2 = tools.updateYtdlp();
const r2 = await dl;
await u2;
ok(r2 === 'ok', `a running download is not broken by the update (${r2})`);
ok(log.indexOf('run end') < log.indexOf('update start'), 'the update waited for the download to finish');

// 3. without the gate the stand-in breaks the same way the real one does
log.length = 0;
const bare = tools.updateYtdlp();
await new Promise((r) => setTimeout(r, 100));
const r3 = await runProcess('yt-dlp', ['-J', 'x']).then(() => 'ok', (e) => e.tail?.[0]);
await bare;
ok(/Error -3/.test(r3), 'a run that skips the gate fails like the report');
await vite.close();
