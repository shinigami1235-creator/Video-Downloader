// a yt-dlp that behaves like the one-file Windows build: -U replaces the program over
// 1.5 s, and any copy that is running while that happens fails the way the real one does
export const log = [];
let replacing = false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const newJobId = () => Math.random().toString(36).slice(2);
export async function runProcess(cmd, args) {
  const name = args.includes('-U') ? 'update' : args.includes('--version') ? 'version' : 'run';
  log.push(`${name} start`);
  if (name === 'update') {
    replacing = true;
    await wait(1500);
    replacing = false;
    log.push('update end');
    return { lines: ['Updated yt-dlp to stable@2026.12.12'] };
  }
  const broke = () => replacing;
  if (broke()) throw Object.assign(new Error('fail'), { tail: ['ERROR: Error -3 while decompressing data: incorrect header check'] });
  await wait(name === 'run' ? 800 : 50);
  if (broke()) throw Object.assign(new Error('fail'), { tail: ['ERROR: Error -3 while decompressing data: incorrect header check'] });
  log.push(`${name} end`);
  return { lines: [name === 'version' ? '2026.12.12' : '{}'] };
}
