import { useEffect, useState } from 'react';
import { Download, MessageCircle, Clock, AlertCircle } from 'lucide-react';
import { Card, Label } from '../components/ui.jsx';
import { getWatch, watchVideoUrl } from '../lib/api.js';

function timeLeft(ms) {
  const h = Math.floor(ms / 3600000);
  if (h >= 1) return `${h} hour${h === 1 ? '' : 's'}`;
  return `${Math.max(1, Math.round(ms / 60000))} minutes`;
}

/** /v/<token>: the private watch page linked from notification emails (and WhatsApp). No sign-in needed to watch. */
export default function WatchPage({ token }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [v, setV] = useState(null);

  useEffect(() => {
    getWatch(token)
      .then((d) => {
        setData(d);
        setV(d.version);
      })
      .catch((e) => setError(e.status === 404 ? 'This link has expired or is not valid. Links work for 48 hours after the email is sent.' : e.message));
  }, [token]);

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-canvas py-10 sm:py-16">
      <div className="mx-auto max-w-[640px] px-5 sm:px-8">
        <p className="text-[13px] font-semibold tracking-[0.08em] text-blue uppercase">Your edit</p>
        <h1 className="mt-3 font-display text-[30px] leading-[1.1] font-bold tracking-[-0.035em] text-ink sm:text-[38px]">Watch your edit</h1>

        {error && (
          <Card className="mt-8 flex items-start gap-3 p-6">
            <AlertCircle size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
            <div>
              <p className="text-[15px] text-ink">{error}</p>
              <a href="/studio" className="mt-3 inline-block text-[14px] font-semibold text-blue">Open AI Koorpu</a>
            </div>
          </Card>
        )}

        {!data && !error && <Card className="mt-8 h-[420px] animate-pulse" aria-busy="true" />}

        {data && (
          <Card className="mt-8 p-4 sm:p-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <Label tone="orange">Version v{v}</Label>
              {data.versions.length > 1 && (
                <div className="flex items-center gap-1 rounded-[12px] border border-line bg-canvas p-1" role="group" aria-label="Choose version">
                  {data.versions.map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={v === n}
                      onClick={() => setV(n)}
                      className={`h-8 rounded-[9px] px-3 text-[13px] font-medium ${v === n ? 'bg-white text-ink shadow-[0_1px_3px_rgba(11,18,32,.12)]' : 'text-muted hover:text-ink'}`}
                    >
                      v{n}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="overflow-hidden rounded-[16px] bg-ink ring-2 ring-orange/70 ring-offset-2 ring-offset-white">
              <video key={v} src={`${watchVideoUrl(token, v)}#t=0.1`} controls playsInline preload="metadata" className="aspect-[4/5] max-h-[62vh] w-full object-contain" />
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <a href={watchVideoUrl(token, v, true)} className="btn-primary inline-flex h-12 items-center justify-center gap-2 rounded-[12px] px-5 text-[15px] font-medium">
                <Download size={18} strokeWidth={1.75} aria-hidden="true" /> Download
              </a>
              <a href={`/studio?job=${encodeURIComponent(data.jobId)}`} className="btn-secondary inline-flex h-12 items-center justify-center gap-2 rounded-[12px] px-5 text-[15px] font-medium">
                <MessageCircle size={18} strokeWidth={1.75} aria-hidden="true" /> Request changes
              </a>
            </div>
            <p className="mt-4 flex items-center gap-1.5 text-[13px] text-muted">
              <Clock size={14} strokeWidth={1.75} aria-hidden="true" />
              This private link expires in {timeLeft(data.expiresAt - Date.now())}.{data.qualityScore != null ? ` Quality report score: ${Math.round(data.qualityScore)}/100.` : ''}
            </p>
            <p className="mt-1 text-[12px] text-faint">Request changes opens the editor; sign in with the account that made this edit.</p>
          </Card>
        )}
      </div>
    </main>
  );
}
