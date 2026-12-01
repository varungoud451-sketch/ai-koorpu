// Streamed multipart upload: files go straight to disk, never fully into memory.
import fs from 'node:fs';
import path from 'node:path';
import Busboy from 'busboy';
import { config } from './config.js';

const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v', '.mkv', '.webm', '.avi', '.mts', '.3gp']);
const MAX_FOOTAGE_FILES = 50;

export class UploadError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function safeName(name, fallback) {
  const base = path.basename(name || fallback).replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, '_');
  return base.slice(-100) || fallback;
}

/**
 * Writes "reference" to <dir>/reference<ext> and each "footage" file to <dir>/footage/NN_<name>.
 * Resolves with { reference, footage[] }. Rejects with UploadError on bad input.
 */
export function receiveUpload(req, dir) {
  return new Promise((resolve, reject) => {
    let bb;
    try {
      bb = Busboy({
        headers: req.headers,
        limits: { files: MAX_FOOTAGE_FILES + 1, fileSize: config.footageMaxBytes, fields: 10 },
      });
    } catch {
      return reject(new UploadError('Expected a multipart/form-data upload.'));
    }

    const footageDir = path.join(dir, 'footage');
    fs.mkdirSync(footageDir, { recursive: true });

    let reference = null;
    const footage = [];
    let footageBytes = 0;
    let failed = null;
    const pending = [];

    const fail = (err) => {
      if (failed) return;
      failed = err;
      req.unpipe(bb);
      req.resume(); // drain the rest so the client gets our response
      reject(err);
    };

    bb.on('file', (field, stream, info) => {
      if (failed) return stream.resume();
      const ext = path.extname(info.filename || '').toLowerCase();
      const looksLikeVideo = VIDEO_EXT.has(ext) || (info.mimeType || '').startsWith('video/');

      if (field !== 'reference' && field !== 'footage') {
        stream.resume();
        return fail(new UploadError(`Unknown upload field "${field}".`));
      }
      if (!looksLikeVideo) {
        stream.resume();
        return fail(new UploadError(`"${info.filename}" is not a video file.`, 415));
      }
      if (field === 'reference' && reference) {
        stream.resume();
        return fail(new UploadError('Only one reference video is allowed.'));
      }

      let target;
      let entry;
      if (field === 'reference') {
        target = path.join(dir, `reference${ext || '.mp4'}`);
        entry = reference = { name: info.filename, path: path.basename(target), size: 0 };
      } else {
        const n = String(footage.length + 1).padStart(2, '0');
        target = path.join(footageDir, `${n}_${safeName(info.filename, `clip${n}${ext}`)}`);
        entry = { name: info.filename, path: `footage/${path.basename(target)}`, size: 0 };
        footage.push(entry);
      }

      const out = fs.createWriteStream(target);
      stream.on('data', (chunk) => {
        entry.size += chunk.length;
        if (field === 'reference' && entry.size > config.referenceMaxBytes) {
          stream.unpipe(out);
          stream.resume();
          fail(new UploadError('The reference video is larger than 200 MB.', 413));
        } else if (field === 'footage' && (footageBytes += chunk.length) > config.footageMaxBytes) {
          stream.unpipe(out);
          stream.resume();
          fail(new UploadError('Raw footage is larger than 1 GB in total.', 413));
        }
      });
      stream.on('limit', () => fail(new UploadError('A file is too large.', 413)));
      stream.pipe(out);
      pending.push(new Promise((res, rej) => { out.on('close', res); out.on('error', rej); }));
    });

    bb.on('filesLimit', () => fail(new UploadError(`Upload at most ${MAX_FOOTAGE_FILES} footage files.`)));
    bb.on('error', (err) => fail(new UploadError(`Upload failed: ${err.message}`)));
    req.on('aborted', () => fail(new UploadError('Upload was cancelled.')));

    bb.on('close', async () => {
      if (failed) return;
      try {
        await Promise.all(pending);
      } catch (err) {
        return fail(new UploadError(`Could not save upload: ${err.message}`, 500));
      }
      if (!reference) return fail(new UploadError('Please add a reference video.'));
      if (!footage.length) return fail(new UploadError('Please add at least one raw footage clip.'));
      if (reference.size === 0 || footage.some((f) => f.size === 0)) {
        return fail(new UploadError('One of the files is empty.'));
      }
      resolve({ reference, footage });
    });

    req.pipe(bb);
  });
}
