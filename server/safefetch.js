// SSRF-safe HTTP client used for every outbound request the server makes for assets.
// - http/https only, no credentials in URLs
// - every hostname is resolved and EVERY resolved address must be public; the socket is pinned to the
//   vetted address (no DNS-rebinding window); re-checked after each redirect (max 3)
// - 20 s overall timeout, streaming size cap
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import fs from 'node:fs';
import { userAgent } from './providers/ua.js';

export const DEFAULT_TIMEOUT_MS = 20_000;
export const MAX_REDIRECTS = 3;

export class FetchBlocked extends Error {}

// Ranges that must never be reached: loopback, private, link-local, CGNAT, multicast, reserved, docs, etc.
const blocked = new net.BlockList();
for (const [a, p] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(a, p, 'ipv4');
for (const [a, p] of [
  ['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8], ['2001:db8::', 32],
  ['100::', 64], ['2001::', 32], ['2002::', 16],
]) blocked.addSubnet(a, p, 'ipv6');

/** True if the IP address is public and allowed. Handles IPv4-mapped / NAT64-embedded IPv6. */
export function isPublicIp(ip) {
  const family = net.isIP(ip);
  if (!family) return false;
  if (family === 4) return !blocked.check(ip, 'ipv4');
  const lower = ip.toLowerCase();
  const embedded = /^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (embedded) return isPublicIp(embedded[1]);
  const hexMapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
  if (hexMapped) {
    const n = (parseInt(hexMapped[1], 16) << 16) | parseInt(hexMapped[2], 16);
    return isPublicIp([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'));
  }
  if (lower.startsWith('64:ff9b:')) return false;
  return !blocked.check(ip, 'ipv6');
}

/** Validate a URL and resolve its host to a vetted public address. Throws FetchBlocked. */
export async function vetUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new FetchBlocked('not a valid URL');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new FetchBlocked(`only http/https allowed (got ${u.protocol})`);
  if (u.username || u.password) throw new FetchBlocked('URLs with credentials are not allowed');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!host || /^localhost$/i.test(host) || /\.localhost$/i.test(host) || /\.(local|internal|lan|home|corp)$/i.test(host)) {
    throw new FetchBlocked(`blocked host: ${host}`);
  }
  let addrs;
  if (net.isIP(host)) addrs = [{ address: host, family: net.isIP(host) }];
  else {
    try {
      addrs = await dns.lookup(host, { all: true, verbatim: true });
    } catch {
      throw new FetchBlocked(`cannot resolve ${host}`);
    }
  }
  if (!addrs.length) throw new FetchBlocked(`cannot resolve ${host}`);
  const bad = addrs.find((a) => !isPublicIp(a.address));
  if (bad) throw new FetchBlocked(`blocked private/local address ${bad.address} for ${host}`);
  return { url: u, address: addrs[0].address, family: addrs[0].family };
}

function requestOnce(vetted, { headers, signal, method = 'GET' }) {
  const { url, address, family } = vetted;
  const lib = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(
      url,
      {
        method,
        headers: { 'Accept-Encoding': 'identity', 'User-Agent': userAgent(), ...headers },
        // Pin the connection to the address we vetted (servername/Host still use the hostname).
        lookup: (_host, opts, cb) => (opts && opts.all ? cb(null, [{ address, family }]) : cb(null, address, family)),
        signal,
      },
      resolve,
    );
    req.on('error', reject);
    req.end();
  });
}

/**
 * Fetch a URL safely. Returns { status, headers, url, body: Buffer } (or writes to opts.toFile).
 * opts: { headers, maxBytes, timeoutMs, toFile, accept }
 */
export async function safeFetch(rawUrl, opts = {}) {
  const { headers = {}, maxBytes = 5 * 1024 * 1024, timeoutMs = DEFAULT_TIMEOUT_MS, toFile = null } = opts;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new FetchBlocked(`timed out after ${timeoutMs / 1000}s`)), timeoutMs);
  try {
    let current = rawUrl;
    for (let hop = 0; ; hop++) {
      const vetted = await vetUrl(current);
      const res = await requestOnce(vetted, { headers, signal: ctrl.signal });
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (hop >= MAX_REDIRECTS) throw new FetchBlocked(`more than ${MAX_REDIRECTS} redirects`);
        current = new URL(res.headers.location, vetted.url).href;
        continue;
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        const err = new Error(`HTTP ${res.statusCode}`);
        err.status = res.statusCode;
        throw err;
      }
      const declared = Number(res.headers['content-length'] || 0);
      if (declared > maxBytes) {
        res.destroy();
        throw new FetchBlocked(`file is larger than ${Math.round(maxBytes / 1048576)} MB`);
      }
      const body = await readCapped(res, maxBytes, toFile);
      return { status: res.statusCode, headers: res.headers, url: vetted.url.href, body };
    }
  } catch (err) {
    if (ctrl.signal.aborted && ctrl.signal.reason instanceof Error) throw ctrl.signal.reason;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function readCapped(res, maxBytes, toFile) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    const out = toFile ? fs.createWriteStream(toFile) : null;
    const fail = (err) => {
      res.destroy();
      if (out) out.destroy();
      if (toFile) fs.rm(toFile, { force: true }, () => {});
      reject(err);
    };
    res.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) return fail(new FetchBlocked(`file is larger than ${Math.round(maxBytes / 1048576)} MB`));
      if (out) out.write(c);
      else chunks.push(c);
    });
    res.on('error', fail);
    res.on('end', () => {
      if (size > maxBytes) return;
      if (out) out.end(() => resolve(null));
      else resolve(Buffer.concat(chunks));
    });
  });
}

export async function getJson(url, opts = {}) {
  const res = await safeFetch(url, { maxBytes: 8 * 1024 * 1024, ...opts, headers: { Accept: 'application/json', ...(opts.headers || {}) } });
  return JSON.parse(res.body.toString('utf8'));
}
