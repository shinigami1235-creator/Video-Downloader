// stands in for the app's backend in t19: real files and real programs, run from Node
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export const paths = { platform: process.platform === 'win32' ? 'windows' : 'linux', cache: process.env.T19_ROOT, appData: process.env.T19_ROOT, arch: 'x86_64', sep: path.sep };
export const join = (...p) => path.join(...p);
export const dirname = path.dirname;
export const basename = (p) => path.basename(p);
export const exists = (p) => fs.access(p).then(() => true, () => false);
export const stat = (p) => fs.stat(p);
export const mkdir = (p) => fs.mkdir(p, { recursive: true });
export const remove = (p) => fs.rm(p, { recursive: true, force: true });
export const rename = fs.rename;
export const writeText = (p, s) => fs.writeFile(p, s);
export const readJson = async (p, or = null) => fs.readFile(p, 'utf8').then(JSON.parse).catch(() => or);
export const writeJson = (p, v) => fs.writeFile(p, JSON.stringify(v));
export const list = async () => [];
export const invoke = async () => {};
export const on = () => () => {};

let n = 0;
export const newJobId = () => `job-${++n}`;
export function runProcess(program, args, { onLine, env } = {}) {
  return new Promise((resolve, reject) => {
    const lines = [];
    const p = spawn(program, args, { env: { ...process.env, ...env } });
    const read = (s) => createInterface({ input: s }).on('line', (l) => { lines.push(l); onLine?.(l); });
    read(p.stdout);
    read(p.stderr);
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve({ code, lines }) : reject(Object.assign(new Error(`stopped with code ${code}`), { code, tail: lines.slice(-12) }))));
  });
}
