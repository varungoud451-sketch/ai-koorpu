// Showcase ("Our edited videos"): finished edits chosen by the owner, kept in DATA_DIR/showcase/ (git-ignored).
// showcase/showcase.json lists them; add one with `node scripts/add-to-showcase.js <jobId> --title "..." --category ...`.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

export const SHOWCASE_DIR = path.join(DATA_DIR, 'showcase');
export const SHOWCASE_FILE = path.join(SHOWCASE_DIR, 'showcase.json');
export const CATEGORIES = { clinics: 'Doctors & clinics', podcasts: 'Podcasts', education: 'Education', business: 'Business', creators: 'Creators' };
const FILE_RE = /^[a-z0-9][a-z0-9_-]{0,80}\.(mp4|jpg)$/;

export function readShowcase() {
  try {
    const list = JSON.parse(fs.readFileSync(SHOWCASE_FILE, 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Public list: only entries whose files exist, with URLs instead of file names. */
export function publicShowcase() {
  const ok = (f) => f && FILE_RE.test(f) && fs.existsSync(path.join(SHOWCASE_DIR, f));
  return readShowcase()
    .filter((e) => ok(e.after))
    .map((e) => ({
      id: e.id,
      title: e.title,
      category: e.category in CATEGORIES ? e.category : 'creators',
      categoryLabel: CATEGORIES[e.category] || CATEGORIES.creators,
      durationSec: e.durationSec || null,
      language: e.language || '',
      afterUrl: `/showcase-media/${e.after}`,
      beforeUrl: ok(e.before) ? `/showcase-media/${e.before}` : null,
      posterUrl: ok(e.poster) ? `/showcase-media/${e.poster}` : null,
    }));
}

/** Absolute path of a showcase file, or null for anything not listed in showcase.json. */
export function showcaseFile(name) {
  if (!FILE_RE.test(name)) return null;
  const listed = readShowcase().some((e) => [e.after, e.before, e.poster].includes(name));
  const file = path.join(SHOWCASE_DIR, name);
  return listed && fs.existsSync(file) ? file : null;
}
