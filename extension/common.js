// Shared by the background worker and the popup.

export const PORTS = [47821, 47822, 47823, 47824, 47825];

/** The port the app answers on, or 0 when the app is closed. */
export async function findApp() {
  const saved = (await chrome.storage.session.get('port')).port;
  const order = saved ? [saved, ...PORTS.filter((p) => p !== saved)] : PORTS;
  for (const port of order) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 700);
      const res = await fetch(`http://127.0.0.1:${port}/ping`, { signal: ctrl.signal });
      clearTimeout(timer);
      const body = await res.json();
      if (body?.app === 'video-downloader' || body?.app === 'youtube-downloader') {
        await chrome.storage.session.set({ port });
        return port;
      }
    } catch {
      // nothing on this port
    }
  }
  return 0;
}

/** Hands links to the app. Returns false when the app is closed. */
export async function sendToApp(payload) {
  const port = await findApp();
  if (!port) return false;
  const res = await fetch(`http://127.0.0.1:${port}/add`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.ok;
}

/** The cookies the browser would send to these addresses, so the app is signed in the same way. */
export async function cookiesFor(urls) {
  const out = new Map();
  for (const url of new Set(urls.filter((u) => /^https?:/i.test(u || '')))) {
    try {
      for (const c of await chrome.cookies.getAll({ url })) out.set(`${c.domain}|${c.path}|${c.name}`, c);
    } catch {
      // an address the browser will not give cookies for
    }
  }
  return [...out.values()];
}

/** True for a request that carries a whole video, a whole song or a stream's playlist, rather than one piece of it. */
/**
 * Facebook and Instagram load a video as a run of pieces of one file, each link marked with
 * bytestart, and send the picture and the sound as two files. Their links carry an efg value
 * that names the file, and the CDN hosts are fbcdn.net and cdninstagram.com.
 */
export function isMetaStream(url) {
  return /(^https?:\/\/[^/]*(fbcdn\.net|cdninstagram\.com)\/|[?&]efg=)/i.test(url);
}

/** The efg value of a Facebook or Instagram file, which is base64 JSON describing it. */
function metaInfo(url) {
  try {
    const efg = new URL(url).searchParams.get('efg') || '';
    return atob(efg.replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    return '';
  }
}

/** Whether a Facebook or Instagram file is the sound half: its vencode_tag ends in audio. */
export function isMetaSound(url, contentType = '') {
  return /^audio\//i.test(contentType) || /"vencode_tag"\s*:\s*"[^"]*audio/i.test(metaInfo(url));
}

/** The id of the video a Facebook or Instagram file belongs to, shared by its picture and sound. */
export function metaVideoId(url) {
  return (/"(?:video_id|xpv_asset_id)"\s*:\s*"?(\d+)/.exec(metaInfo(url)) || [])[1] || '';
}

export function isVideoRequest(url, contentType = '', size = 0) {
  if (/googlevideo\.com|\.ytimg\.com|doubleclick|googlesyndication|imasdk/i.test(url)) return false;
  if (isMetaStream(url) && /^(video|audio)\//i.test(contentType)) {
    // a chat clip of a few seconds is small, so only images and stray bits are left out
    return !size || size > (isMetaSound(url, contentType) ? 8 : 40) * 1024;
  }
  if (/\.(ts|m4s|aac|vtt|webvtt|key)(\?|$)/i.test(url) || /[?&](range|bytestart)=|\/seg[-_]?\d|\/segment|\/chunk|\/frag/i.test(url)) return false;
  const type = contentType.toLowerCase();
  if (/mpegurl|dash\+xml/.test(type) || /\.(m3u8|mpd)(\?|$)/i.test(url)) return true;
  // short clips are usually ads and previews
  if (/^video\//.test(type) || /\.(mp4|webm|m4v|mov)(\?|$)/i.test(url)) return !size || size > 400 * 1024;
  // short sounds are usually button clicks and notification chimes
  if (isAudio(url, type)) return !size || size > 150 * 1024;
  return false;
}

export function isAudio(url, contentType = '') {
  return /^audio\//i.test(contentType) || /\.(mp3|m4a|wav|flac|ogg|oga|opus)(\?|$)/i.test(url);
}

export function streamKind(url, contentType = '') {
  if (isMetaStream(url)) return isMetaSound(url, contentType) ? 'Sound' : 'Video file';
  if (/mpegurl/i.test(contentType) || /\.m3u8/i.test(url)) return 'HLS stream';
  if (/dash\+xml/i.test(contentType) || /\.mpd/i.test(url)) return 'DASH stream';
  if (isAudio(url, contentType)) return 'Audio file';
  return 'Video file';
}

/** Drops the parts of an address that change on every request. */
export function cleanUrl(url) {
  try {
    const u = new URL(url);
    for (const k of ['range', 'bytestart', 'byteend', '_', 't']) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return url;
  }
}

/**
 * Whether the page's own link is the video, which yt-dlp reads straight from the link.
 * These sites play from a stream the page builds itself, so the link is the dependable way.
 */
export function isVideoPage(url) {
  return [
    /youtube\.com\/(watch|shorts|live)\b|youtu\.be\//i,
    /facebook\.com\/(reels?\/\d|watch\/?\?(.*&)?v=\d|share\/(r|v)\/|.+\/videos\/)|fb\.watch\//i,
    /tiktok\.com\/@[^/]+\/video/i,
    /instagram\.com\/((p|reels?|tv)\/|stories\/)/i,
    /threads\.(net|com)\/@[^/]+\/post\//i,
    /vimeo\.com\/\d+/i,
    /(x|twitter)\.com\/[^/]+\/status\/\d+/i,
  ].some((re) => re.test(url || ''));
}

/**
 * The streams to offer: a Facebook or Instagram picture file gets the sound file caught
 * closest in time to it as its audioUrl, and those sound files aren't listed on their own.
 */
export function pairStreams(list) {
  // Instagram can load one video at two sizes; keep the bigger file of each
  const biggest = new Map();
  for (const s of list) {
    const id = isMetaStream(s.url) && s.kind !== 'Sound' ? metaVideoId(s.url) : '';
    if (id && (!biggest.has(id) || (s.size || 0) > (biggest.get(id).size || 0))) biggest.set(id, s);
  }
  list = list.filter((s) => {
    const id = isMetaStream(s.url) && s.kind !== 'Sound' ? metaVideoId(s.url) : '';
    return !id || biggest.get(id) === s;
  });
  const sounds = list.filter((s) => s.kind === 'Sound');
  const used = new Set();
  const out = [];
  for (const s of list) {
    if (s.kind === 'Sound') continue;
    if (isMetaStream(s.url) && sounds.length) {
      // the sound with the same video id; one with no id is matched by the time it was caught
      const id = metaVideoId(s.url);
      const same = id ? sounds.filter((a) => metaVideoId(a.url) === id) : [];
      const pool = same.length ? same : sounds.filter((a) => !id || !metaVideoId(a.url));
      if (!pool.length) {
        out.push(s);
        continue;
      }
      const near = pool.reduce((a, b) => (Math.abs(b.at - s.at) < Math.abs(a.at - s.at) ? b : a));
      used.add(near.url);
      out.push({ ...s, audioUrl: near.url });
    } else out.push(s);
  }
  // a sound file with no picture to go with it, like a voice message, is offered as it is
  for (const s of sounds) if (!used.has(s.url)) out.push({ ...s, kind: 'Audio file' });
  return out;
}
