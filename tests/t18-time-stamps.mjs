// Transcript time stamps: each paragraph starts with the time it is said, and talk with no
// pause is cut every 30 seconds so a stamp is never far from its words.
import { createServer } from 'vite';
const stub = (f) => new URL(`./stubs/${f}`, import.meta.url).pathname;
const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
const ok = (c, m) => (c ? console.log('ok', m) : fail(m));

const vite = await createServer({
  server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent',
  resolve: { alias: [{ find: /^\.\.\/backend\/index\.js$/, replacement: stub('backend.js') }, { find: /^\.\.\/backend\/proc\.js$/, replacement: stub('proc.js') }] },
});
const { toParagraphs, clockStamp } = await vite.ssrLoadModule('/src/engine/transcribe.js');

ok(clockStamp(75.4) === '1:15' && clockStamp(3725) === '1:02:05' && clockStamp(0) === '0:00', 'times read 1:15 and 1:02:05');

// 90 seconds of talk with no pause, a 5-second gap, then talk past the hour
const segs = [];
for (let t = 0; t < 90; t += 6) segs.push({ text: `Line at ${t}.`, from: t, to: t + 6 });
segs.push({ text: '[Music]', from: 90, to: 95 });
segs.push({ text: 'After the break.', from: 95, to: 99 });
segs.push({ text: 'Late in the talk.', from: 3725, to: 3730 });
const plain = toParagraphs(segs);
const stamped = toParagraphs(segs, { stamps: true });
console.log(stamped);
ok(!/\[\d/.test(plain) && plain.split('\n\n').length === 3, 'without stamps the text is unchanged: 3 paragraphs, no times');
const paras = stamped.split('\n\n');
ok(paras.every((p) => /^\[\d+:\d\d(:\d\d)?\] /.test(p)), 'every paragraph starts with its time');
ok(paras[0].startsWith('[0:00] Line at 0.') && paras[1].startsWith('[0:30] Line at 30.') && paras[2].startsWith('[1:00] Line at 60.'), 'unbroken talk is cut at 0:00, 0:30 and 1:00');
ok(paras.includes('[1:35] After the break.') && paras.includes('[1:02:05] Late in the talk.'), 'a pause starts a new stamped paragraph, and past an hour it reads 1:02:05');
ok(!/Music/.test(stamped), 'sounds like [Music] stay out');
// a part cut from 10:00 onwards keeps the video's own times
const part = toParagraphs([{ text: 'Part start.', from: 0, to: 4 }, { text: 'Later.', from: 40, to: 44 }], { stamps: true, offset: 600 });
ok(part === '[10:00] Part start.\n\n[10:40] Later.', `a part from 10:00 is stamped 10:00 and 10:40 (${JSON.stringify(part)})`);
await vite.close();
