// Which page links the extension's list offers as the video itself.
import { isVideoPage } from '../extension/common.js';
const fail = (m) => { console.log('FAIL', m); process.exitCode = 1; };
const yes = [
  'https://www.facebook.com/reel/1139054205762222',
  'https://www.facebook.com/reels/1139054205762222/',
  'https://www.facebook.com/watch/?ref=saved&v=1654964246308578',
  'https://www.facebook.com/watch?v=1654964246308578',
  'https://www.facebook.com/share/r/1AbCdEf/',
  'https://www.facebook.com/share/v/1AbCdEf/',
  'https://fb.watch/abc123/',
  'https://www.facebook.com/somepage/videos/123456789/',
  'https://www.youtube.com/watch?v=8spnOt63-A4',
  'https://www.youtube.com/shorts/_U7rycD7lPA',
  'https://www.youtube.com/live/abcdef',
  'https://youtu.be/abc',
  'https://www.tiktok.com/@xxk1ngjeffxx/video/7584287688631635213',
  'https://www.instagram.com/p/Ddj3Q8EgSku/',
  'https://www.instagram.com/reel/Ddj3Q8EgSku/',
  'https://www.instagram.com/stories/someone/123/',
  'https://www.threads.net/@someone/post/ABC123',
  'https://vimeo.com/123456',
  'https://x.com/someone/status/1234567890',
];
const no = ['https://www.facebook.com/', 'https://www.facebook.com/reel/', 'https://www.facebook.com/somepage', 'https://www.youtube.com/', 'https://www.instagram.com/someone/', 'https://example.com/watch'];
for (const u of yes) if (!isVideoPage(u)) fail('should be a video page: ' + u);
for (const u of no) if (isVideoPage(u)) fail('should not be a video page: ' + u);
if (!process.exitCode) console.log(`ok all ${yes.length + no.length} links read right`);
