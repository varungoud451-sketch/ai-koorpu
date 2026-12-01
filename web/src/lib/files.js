export const MB = 1024 * 1024;
export const REFERENCE_MAX = 200 * MB;
export const FOOTAGE_MAX = 1024 * MB;

const VIDEO_EXT = /\.(mp4|mov|mkv|webm|m4v)$/i;
export const ACCEPT = '.mp4,.mov,.mkv,.webm,.m4v,video/mp4,video/quicktime,video/webm,video/x-matroska';

// Only real video files; skip hidden files like macOS "._clip.mp4".
export const isVideo = (file) => VIDEO_EXT.test(file.name) && !file.name.startsWith('.');

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * MB) return `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)} MB`;
  return `${(bytes / 1024 / MB).toFixed(2)} GB`;
}

const byPath = (a, b) => a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' });

/** Files picked with <input webkitdirectory>: returns { files, folderName } sorted by path. */
export function filesFromInput(fileList) {
  const items = [...fileList].map((file) => ({ file, path: file.webkitRelativePath || file.name }));
  const top = new Set(items.map((i) => i.path.split('/')[0]).filter((_, idx) => items[idx].path.includes('/')));
  return { files: items.sort(byPath).map((i) => i.file), folderName: top.size === 1 ? [...top][0] : null };
}

/**
 * Files dropped onto the page, reading folders recursively.
 * Must be called synchronously inside the drop handler (the browser clears the items afterwards).
 */
export function filesFromDrop(dataTransfer) {
  const entries = [...(dataTransfer.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  const plain = [...dataTransfer.files];
  return (async () => {
    if (!entries.length) return { files: plain, folderName: null };
    const found = [];
    const walk = async (entry) => {
      if (entry.isFile) {
        const file = await new Promise((res, rej) => entry.file(res, rej));
        found.push({ file, path: entry.fullPath || file.name });
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        // readEntries returns results in batches until it returns an empty list.
        for (;;) {
          const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
          if (!batch.length) break;
          for (const e of batch) await walk(e);
        }
      }
    };
    for (const e of entries) await walk(e);
    const dirs = entries.filter((e) => e.isDirectory);
    return { files: found.sort(byPath).map((f) => f.file), folderName: dirs.length === 1 ? dirs[0].name : null };
  })();
}
