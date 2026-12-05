// Browser notifications ("Get notified when your edit finishes"). Free and built into the browser: no server, no keys.
// They work while the AI Koorpu tab is open, even in the background or minimised. When the tab is closed, the email
// notification covers it.

const DISMISS_KEY = 'koorpu:browser-notify-dismissed';

export const notifySupported = () => typeof window !== 'undefined' && 'Notification' in window && window.isSecureContext;
export const notifyPermission = () => (notifySupported() ? Notification.permission : 'unsupported'); // default | granted | denied

export const notifyDismissed = () => localStorage.getItem(DISMISS_KEY) === '1';
export const dismissNotifyPrompt = () => localStorage.setItem(DISMISS_KEY, '1');

/** Asks the browser for permission. Resolves to 'granted', 'denied' or 'default'. */
export async function requestNotifyPermission() {
  if (!notifySupported()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/** Shows a notification if allowed and the user isn't looking at this tab. Clicking it brings the tab back. */
export function showBrowserNotification(title, body, { tag = 'koorpu-edit', force = false } = {}) {
  if (notifyPermission() !== 'granted') return false;
  if (!force && document.visibilityState === 'visible' && document.hasFocus()) return false;
  try {
    const icon = document.querySelector('link[rel="icon"]')?.href;
    const n = new Notification(title, { body, tag, icon });
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return true;
  } catch {
    return false; // some mobile browsers only allow notifications from a service worker
  }
}

/** What to tell the user when a job moves from `prev` to `job` (or null when nothing worth a notification happened). */
export function jobNotification(prev, job) {
  if (!prev || !job || prev.id !== job.id) return null;
  if (job.status === 'done' && job.version > (prev.version || 0)) {
    return job.version === 1
      ? { title: 'Your edit is ready 🎬', body: 'AI Koorpu finished your video. Click to watch it.' }
      : { title: `Version ${job.version} is ready`, body: 'Your changes are done. Click to watch them.' };
  }
  if (job.status === 'awaiting_approval' && prev.status !== 'awaiting_approval') {
    return { title: 'AI Koorpu needs you', body: 'Please choose the online images and clips for your edit.' };
  }
  if (job.status === 'error' && prev.status !== 'error') {
    return { title: 'Your edit stopped', body: job.error || 'Something went wrong. Open AI Koorpu to try again.' };
  }
  return null;
}
