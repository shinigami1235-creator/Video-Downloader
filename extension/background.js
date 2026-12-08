// Adds the right-click menu and remembers the video streams each tab loads, which the
// popup lists alongside the players it finds.

import { sendToApp, cookiesFor, isVideoRequest, streamKind, cleanUrl, pairStreams, isMetaStream, isVideoPage } from './common.js';

const MENU = {
  video: 'Download with Video Downloader',
  link: 'Download this link with Video Downloader',
  page: 'Find videos on this page with Video Downloader',
};

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'video', title: MENU.video, contexts: ['video', 'audio', 'frame'] });
    chrome.contextMenus.create({ id: 'link', title: MENU.link, contexts: ['link'] });
    chrome.contextMenus.create({ id: 'page', title: MENU.page, contexts: ['page', 'image'] });
  });
  // the Download button on players was taken out in 1.3.0
  chrome.storage.local.remove('playerButton');
});

// ---- streams each tab loads ----------------------------------------------------

const key = (tabId) => `streams-${tabId}`;

// saves run one after another, since a picture and its sound load at the same moment and
// two saves read at once would each write back a list without the other's file
let saving = Promise.resolve();
function remember(tabId, entry) {
  saving = saving.then(async () => {
    const k = key(tabId);
    const list = (await chrome.storage.session.get(k))[k] || [];
    const seen = list.find((x) => x.url === entry.url);
    // a video still loading counts as just played, so the newest is the one playing now
    if (seen) seen.at = entry.at;
    else list.push(entry);
    await chrome.storage.session.set({ [k]: list.slice(-30) });
  }).catch(() => {});
  return saving;
}

chrome.webRequest.onHeadersReceived.addListener(
  async (d) => {
    const headers = Object.fromEntries((d.responseHeaders || []).map((h) => [h.name.toLowerCase(), h.value || '']));
    const type = headers['content-type'] || '';
    const range = /\/(\d+)$/.exec(headers['content-range'] || '');
    const size = range ? Number(range[1]) : Number(headers['content-length'] || 0);
    if (!isVideoRequest(d.url, type, size)) return;
    const url = cleanUrl(d.url);
    const entry = { url, kind: streamKind(url, type), size, frameUrl: d.frameId > 0 ? d.initiator || '' : '', at: Date.now() };
    for (const id of await tabsFor(d)) remember(id, entry);
  },
  { urls: ['<all_urls>'], types: ['media', 'xmlhttprequest', 'other', 'sub_frame'] },
  ['responseHeaders'],
);

// Instagram and Facebook can load videos through the site's own background worker, and
// those requests belong to no tab, so they go to the tab in front on that site
async function tabsFor(d) {
  if (d.tabId >= 0) return [d.tabId];
  // the popup's own previews come from the extension and belong to no page
  if (!d.initiator || /^chrome-extension:/.test(d.initiator) || !isMetaStream(d.url)) return [];
  // only the tab in front: a feed open in another tab must not fill this one's list
  const tabs = await chrome.tabs.query({ url: `${d.initiator}/*`, active: true }).catch(() => []);
  return tabs.map((t) => t.id);
}

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.url) chrome.storage.session.remove(key(tabId));
});
chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove(key(tabId)));

// ---- right-click ------------------------------------------------------------------

async function latestStream(tabId) {
  const list = pairStreams((await chrome.storage.session.get(key(tabId)))[key(tabId)] || []);
  return list.sort((a, b) => a.at - b.at)[list.length - 1] || null;
}

function notify(message) {
  chrome.notifications.create({ type: 'basic', iconUrl: 'icons/icon128.png', title: 'Video Downloader', message });
}

/** Works out what to send for a video the user picked: its file, the player's frame, or the page. */
async function itemForVideo({ src, frameUrl, page, tabId }) {
  if (src && /^https?:/i.test(src)) return { url: src, title: page.title, kind: 'media' };
  if (frameUrl && frameUrl !== page.url) return { url: frameUrl, title: '', kind: 'embed' };
  // the player plays a stream it assembles itself, so send the stream it loaded
  const s = tabId != null ? await latestStream(tabId) : null;
  return s ? { url: s.url, audioUrl: s.audioUrl, title: page.title, kind: 'media' } : { url: page.url, title: page.title, kind: 'page' };
}

/** Sends one item with the browser's sign-in. Returns false when the app is closed. */
async function send(page, item) {
  const { signIn = true } = await chrome.storage.local.get('signIn');
  const cookies = signIn ? await cookiesFor([page.url, item.url]) : [];
  try {
    return await sendToApp({ page, items: [item], cookies });
  } catch {
    return false;
  }
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const page = { url: tab?.url || info.pageUrl || '', title: tab?.title || '' };
  let item = null;
  if (info.menuItemId === 'link' && info.linkUrl) {
    item = { url: info.linkUrl, title: info.selectionText || '', kind: 'link' };
  } else if (info.menuItemId === 'video') {
    item = await itemForVideo({ src: info.srcUrl, frameUrl: info.frameUrl, page, tabId: tab?.id });
  } else if (!isVideoPage(page.url) && tab?.id != null && (await latestStream(tab.id))) {
    // a page with no video link of its own, like a chat, where the site covers the video
    // so only the page menu shows: send the video the tab played
    item = await itemForVideo({ page, tabId: tab.id });
  } else {
    item = { url: page.url, title: page.title, kind: 'page' };
  }
  if (!item?.url) return;
  if (!(await send(page, item))) notify('Open the Video Downloader app, then try again.');
});
