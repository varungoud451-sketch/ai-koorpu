export const MB = 1024 * 1024;
export const REFERENCE_MAX = 200 * MB;
export const FOOTAGE_MAX = 1024 * MB;

const VIDEO_EXT = /\.(mp4|mov|m4v|mkv|webm|avi|mts|3gp)$/i;
export const ACCEPT = 'video/*,.mp4,.mov,.m4v,.mkv,.webm,.avi,.mts,.3gp';

export const isVideo = (file) => file.type.startsWith('video/') || VIDEO_EXT.test(file.name);

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * MB) return `${(bytes / MB).toFixed(1)} MB`;
  return `${(bytes / 1024 / MB).toFixed(2)} GB`;
}
