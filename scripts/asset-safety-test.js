// Safety + provider tests for internet assets (network required). Run: node scripts/asset-safety-test.js
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import '../server/config.js';
import { safeFetch, isPublicIp } from '../server/safefetch.js';
import { downloadVerified, searchRequests, downloadSelections } from '../server/assets.js';
import { findCandidates } from '../server/providers/index.js';
import { normaliseLicence } from '../server/providers/licence.js';
import * as wikimedia from '../server/providers/wikimedia.js';
import * as nasa from '../server/providers/nasa.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'jobs', '_assetsafety');
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });

let fails = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) fails++;
};
// Passes only if the request is refused for the expected reason (so a remote 4xx can't pass by accident).
async function blocked(url, label, opts, reason = /blocked|not a valid|only http|cannot resolve|credentials/) {
  try {
    await safeFetch(url, { maxBytes: 1024 * 1024, ...opts });
    check(false, label, 'request was allowed');
  } catch (e) {
    check(reason.test(e.message), label, e.message);
  }
}

console.log('— Bad URLs');
await blocked('not a url', 'garbage string');
await blocked('ftp://example.com/a.jpg', 'ftp scheme');
await blocked('file:///C:/Windows/win.ini', 'file scheme');
await blocked('javascript:alert(1)', 'javascript scheme');
await blocked('https://does-not-exist.invalid/a.jpg', 'unresolvable host');
await blocked('https://user:pass@example.com/a.jpg', 'credentials in URL');

console.log('\n— Private / local addresses (must be blocked)');
for (const u of [
  'http://127.0.0.1:3000/api/health', 'http://localhost:3000/api/health', 'http://192.168.1.1/', 'http://10.0.0.1/',
  'http://172.16.5.4/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]:3000/', 'http://[::ffff:127.0.0.1]:3000/',
  'http://[fe80::1]/', 'http://0x7f000001:3000/', 'http://2130706433:3000/', 'http://0.0.0.0:3000/', 'http://100.64.0.1/',
  'http://localtest.me:3000/', 'http://127.0.0.1.nip.io:3000/',
]) await blocked(u, u);
check(isPublicIp('8.8.8.8') && !isPublicIp('::ffff:7f00:1') && !isPublicIp('64:ff9b::a00:1'), 'IP classifier edge cases');

console.log('\n— Redirects, timeout, size, type');
await blocked('https://postman-echo.com/redirect-to?url=http%3A%2F%2F127.0.0.1%3A3000%2Fapi%2Fhealth', 'public URL redirecting to 127.0.0.1', {}, /blocked private\/local address 127\.0\.0\.1/);
await blocked('https://postman-echo.com/redirect-to?url=http%3A%2F%2F169.254.169.254%2Flatest%2Fmeta-data%2F', 'public URL redirecting to cloud metadata IP', {}, /blocked private\/local address 169\.254/);
await blocked('https://httpbin.dev/redirect-to?url=http%3A%2F%2Flocalhost%3A3000%2F', 'public URL redirecting to localhost', {}, /blocked host: localhost/);
await blocked('https://httpbingo.org/redirect/5', 'more than 3 redirects', {}, /more than 3 redirects/);
let t0 = Date.now();
await blocked('https://httpbingo.org/delay/9', 'slow server times out (timer set to 4 s for the test)', { timeoutMs: 4000 }, /timed out after 4s/);
check(Date.now() - t0 < 6000, 'timeout fired on time', `${((Date.now() - t0) / 1000).toFixed(1)}s`);
check((await import('../server/safefetch.js')).DEFAULT_TIMEOUT_MS === 20000, 'default timeout is 20 s');
try {
  await downloadVerified('https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4', path.join(dir, 'assets', 'big'), 'video');
  check(false, 'oversized file (>50 MB) refused');
} catch (e) {
  check(/larger than 50 MB/.test(e.message), 'oversized file (>50 MB) refused', e.message);
}
check(!fs.readdirSync(path.join(dir, 'assets')).some((f) => f.startsWith('big')), 'no partial file left behind');
try {
  await downloadVerified('https://commons.wikimedia.org/wiki/Main_Page', path.join(dir, 'assets', 'html'), 'image');
  check(false, 'HTML page posing as image refused');
} catch (e) {
  check(/unrecognised file type/.test(e.message), 'HTML page posing as image refused', e.message);
}

console.log('\n— Real downloads (verified by magic bytes + ffprobe, re-encoded)');
const img = (await wikimedia.search('city skyline', 'image'))[0];
const imgFile = await downloadVerified(img.download_url, path.join(dir, 'assets', 'img1'), 'image');
check(/\.jpg$/.test(imgFile), 'Wikimedia image downloaded and re-encoded', `${path.basename(imgFile)} ${Math.round(fs.statSync(imgFile).size / 1024)} KB, ${img.license}`);
try {
  await downloadVerified(img.download_url, path.join(dir, 'assets', 'imgasvideo'), 'video');
  check(false, 'image refused when a video was expected');
} catch (e) {
  check(true, 'image refused when a video was expected', e.message);
}
const vids = (await nasa.search('ocean waves', 'video'));
const vid = vids[0];
const vidFile = await downloadVerified(vid.download_url, path.join(dir, 'assets', 'vid1'), 'video');
const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,codec_type:format=duration', '-of', 'csv=p=0', vidFile], { encoding: 'utf8' }).trim().replace(/\r?\n/g, ' | ');
check(/h264/.test(probe) && !/audio/.test(probe), 'NASA video downloaded and re-encoded to H.264 with no audio', probe);

console.log('\n— Licence filter');
const L = (n, u) => normaliseLicence(n, u)?.code || 'REJECTED';
const cases = [
  ['CC BY-SA 4.0', '', 'cc-by-sa'], ['CC BY 2.0', '', 'cc-by'], ['CC0', '', 'cc0'], ['Public domain', '', 'pd'],
  ['', 'https://creativecommons.org/publicdomain/mark/1.0/', 'pd'], ['CC BY-NC 2.0', '', 'REJECTED'], ['CC BY-ND 4.0', '', 'REJECTED'],
  ['', 'http://creativecommons.org/licenses/by-nc-sa/3.0/', 'REJECTED'], ['', '', 'REJECTED'], ['All rights reserved', '', 'REJECTED'], ['GFDL', '', 'REJECTED'],
];
for (const [n, u, want] of cases) check(L(n, u) === want, `licence "${n || u || '(none)'}" -> ${want}`, L(n, u));

console.log('\n— One provider failing / rate-limited');
const broken = { id: 'broken', name: 'Broken provider', enabled: () => true, search: async () => { throw new Error('ECONNRESET'); } };
const limited = { id: 'limited', name: 'Rate-limited provider', enabled: () => true, search: async () => { const e = new Error('HTTP 429'); e.status = 429; throw e; } };
const logs = [];
const state = { failed: new Set() };
const got = await findCandidates({ query: 'ocean waves', type: 'image' }, { providers: [broken, limited, wikimedia], state, log: (l) => logs.push(l) });
check(got.length === 3 && got.every((g) => g.provider === 'Wikimedia Commons'), 'other providers still return results', logs.join(' / '));
const again = await findCandidates({ query: 'city skyline', type: 'image' }, { providers: [broken, limited, wikimedia], state, log: (l) => logs.push(l) });
check(again.length === 3 && logs.length === 2, 'failed providers are skipped for the rest of the job');

console.log('\n— Search -> pick -> download (server side), incl. a private-IP user link and a skipped request');
const reqs = [
  { id: 'r1', type: 'image', query: 'city skyline', purpose: 'B-roll for "the city"', start_time: 4, duration: 2 },
  { id: 'r2', type: 'video', query: 'ocean waves', purpose: 'B-roll for "calm"', start_time: 12, duration: 2 },
  { id: 'r3', type: 'image', query: 'office team', purpose: 'B-roll for "team"', start_time: 20, duration: 2 },
  { id: 'r4', type: 'image', query: 'zzqxv nonexistent thing 12345', purpose: 'nothing will match', start_time: 30, duration: 2 },
];
const options = await searchRequests(dir, reqs, { log: (l) => console.log('   ' + l) });
check(options.slice(0, 3).every((o) => o.candidates.length === 3 && o.candidates.every((c) => fs.existsSync(path.join(dir, 'assets', 'thumbs', c.thumb)))), '3 candidates with local thumbnails for each real query');
const { manifest, fallbacks } = await downloadSelections(dir, options, {
  r1: { candidate: 1 }, r2: { candidate: 0 }, r3: { url: 'http://127.0.0.1:3000/api/health' }, r4: 'skip',
}, { log: (l) => console.log('   ' + l) });
check(manifest.length === 2 && manifest.every((m) => fs.existsSync(path.join(dir, m.file)) && m.license && m.creator && m.source_url && m.provider), 'manifest lists the 2 chosen files with licence, creator, source, provider');
check(fallbacks.map((f) => f.id).join(',') === 'r3,r4' && fallbacks.every((f) => f.source.type === 'graphic'), 'blocked link + skipped request fall back to generated graphics', JSON.stringify(fallbacks.map((f) => f.source.text)));
check(/Licence:/.test(fs.readFileSync(path.join(dir, 'credits.txt'), 'utf8')), 'credits.txt written');

try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* OneDrive may hold a lock briefly */ }
console.log(fails ? `\n${fails} FAILED` : '\nAll asset safety tests passed');
process.exit(fails ? 1 : 0);
