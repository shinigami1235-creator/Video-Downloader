// stands in for the app's backend in t17: a Windows machine with nothing else
export const paths = { platform: 'windows', cache: '/x', arch: 'x86_64', sep: '\\' };
export const join = (...p) => p.join('/');
export const dirname = (p) => p.split('/').slice(0, -1).join('/');
export const exists = async () => false;
export const list = async () => [];
export const mkdir = async () => {};
export const remove = async () => {};
export const invoke = async () => {};
export const on = () => () => {};
