import { useState } from 'react';
import { BellPlus, BellRing, X } from 'lucide-react';
import { Button } from './ui.jsx';
import {
  dismissNotifyPrompt, notifyDismissed, notifyPermission, requestNotifyPermission, showBrowserNotification,
} from '../lib/browserNotify.js';

/**
 * "Get notified when your edit finishes": asks once for browser notifications while an edit runs.
 * Hidden when the browser can't do it, when it was already allowed or blocked, or after "Not now".
 */
export default function BrowserNotifyCard({ className = '' }) {
  const [state, setState] = useState(() => {
    const p = notifyPermission();
    if (p === 'unsupported' || p === 'granted' || p === 'denied' || notifyDismissed()) return 'hidden';
    return 'ask';
  });

  if (state === 'hidden') return null;

  const turnOn = async () => {
    const result = await requestNotifyPermission();
    if (result === 'granted') {
      showBrowserNotification('Notifications are on', 'We’ll tell you here when your edit is ready or needs you.', { force: true, tag: 'koorpu-on' });
      setState('on');
      setTimeout(() => setState('hidden'), 4000);
    } else if (result === 'denied') {
      setState('blocked');
    }
  };
  const notNow = () => {
    dismissNotifyPrompt();
    setState('hidden');
  };

  return (
    <div role="region" aria-label="Browser notifications"
      className={`animate-fade-up relative rounded-[20px] border border-line bg-white px-5 py-4 shadow-[var(--shadow-card)] sm:px-6 ${className}`}>
      {state === 'ask' && (
        <button type="button" onClick={notNow} aria-label="Close"
          className="absolute top-3 right-3 grid size-8 place-items-center rounded-full text-faint transition-colors hover:bg-canvas hover:text-ink">
          <X size={16} strokeWidth={1.75} />
        </button>
      )}
      <div className="flex gap-3 pr-8">
        <span className="mt-0.5 shrink-0 text-ink" aria-hidden="true">
          {state === 'on' ? <BellRing size={18} strokeWidth={1.75} className="text-success" /> : <BellPlus size={18} strokeWidth={1.75} />}
        </span>
        <div className="min-w-0">
          {state === 'ask' && (
            <>
              <p className="text-[15px] font-semibold text-ink">Get notified when your edit finishes</p>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted">
                Your browser tells you when the edit is ready or needs you, even if you switch to another tab or app.
              </p>
              <p className="mt-1 text-[13px] text-faint">You can change this anytime in your browser settings.</p>
              <div className="mt-3.5 flex flex-wrap gap-2">
                <button type="button" onClick={turnOn}
                  className="inline-flex h-9 items-center rounded-full bg-ink px-4 text-[13px] font-medium text-white transition-colors hover:bg-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue">
                  Turn on notifications
                </button>
                <Button variant="secondary" size="sm" className="!rounded-full" onClick={notNow}>Not now</Button>
              </div>
            </>
          )}
          {state === 'on' && (
            <p className="text-[15px] font-semibold text-ink" role="status">Notifications are on. We’ll tell you when it’s ready.</p>
          )}
          {state === 'blocked' && (
            <div role="status">
              <p className="text-[15px] font-semibold text-ink">Notifications are blocked in this browser</p>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted">
                To turn them on, click the icon next to the web address, allow Notifications, then reload the page.
                We’ll still email you if you turned that on.
              </p>
              <div className="mt-3">
                <Button variant="secondary" size="sm" className="!rounded-full" onClick={notNow}>OK</Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
