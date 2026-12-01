import { useEffect, useState } from 'react';
import Nav from './components/Nav.jsx';
import UploadSteps from './components/UploadSteps.jsx';
import Progress from './components/Progress.jsx';
import Result from './components/Result.jsx';
import Assistant from './components/Assistant.jsx';
import { Card } from './components/ui.jsx';
import { useUploads } from './lib/useUploads.js';
import { useJob } from './lib/useJob.js';
import { sendChat, startJob } from './lib/api.js';

const JOB_KEY = 'koorpu:job';
const chatKey = (id) => `koorpu:chat:${id}`;

export default function App() {
  const uploads = useUploads();
  const [jobId, setJobId] = useState(() => localStorage.getItem(JOB_KEY));
  const { job, logs, connectionError } = useJob(jobId);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState(null);
  const [messages, setMessages] = useState([]);
  const [chatBusy, setChatBusy] = useState(false);

  // Remember the job (and its chat) so a page refresh doesn't lose it.
  useEffect(() => {
    if (jobId) localStorage.setItem(JOB_KEY, jobId);
    else localStorage.removeItem(JOB_KEY);
    setMessages(jobId ? JSON.parse(localStorage.getItem(chatKey(jobId)) || '[]') : []);
  }, [jobId]);
  useEffect(() => {
    if (jobId) localStorage.setItem(chatKey(jobId), JSON.stringify(messages));
  }, [jobId, messages]);

  // A remembered job that expired on the server: go back to the start.
  useEffect(() => {
    if (!jobId) return;
    fetch(`/api/jobs/${jobId}`).then((r) => r.status === 404 && setJobId(null)).catch(() => {});
  }, [jobId]);

  const start = async () => {
    setStarting(true);
    setStartError(null);
    try {
      const draftId = await uploads.getDraftId();
      const { jobId: id } = await startJob(draftId);
      setJobId(id);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setStartError(err.message);
    } finally {
      setStarting(false);
    }
  };

  const restart = () => {
    if (jobId) localStorage.removeItem(chatKey(jobId));
    uploads.reset();
    setJobId(null);
    setChatBusy(false);
  };

  const send = async (text) => {
    setMessages((m) => [...m, { role: 'user', text }]);
    setChatBusy(true);
    try {
      const { reply, version } = await sendChat(jobId, text);
      setMessages((m) => [...m, { role: 'assistant', text: reply, version }]);
    } catch (err) {
      setMessages((m) => [...m, { role: 'assistant', text: err.message, error: true }]);
    } finally {
      setChatBusy(false);
    }
  };

  const hasResult = job?.version >= 1;
  const working = job && (job.status === 'running' || job.status === 'queued');
  const revising = hasResult && (working || chatBusy);
  const revisionsLeft = hasResult ? Math.max(0, 5 - (job.revisions || 0)) : null;

  let hint = 'Upload a reference and your footage. Once your first edit is ready, ask me for changes here.';
  if (jobId && !hasResult) hint = 'I’m editing your footage. When it’s ready, tell me what to change.';
  if (hasResult) hint = revisionsLeft ? 'What should I change? Try one of the suggestions below.' : 'You’ve used all 5 revisions for this edit.';

  return (
    <div className="min-h-screen bg-white">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm">
        Skip to content
      </a>
      <Nav />

      <main id="main" className="mx-auto max-w-6xl px-5 pb-24 sm:px-8">
        <section className="max-w-2xl pt-16 pb-12 sm:pt-24 sm:pb-16">
          <h1 className="font-serif text-[44px] leading-[1.05] tracking-[-0.01em] text-ink sm:text-[64px]">
            Edit like the reference. <span className="italic text-muted">In minutes.</span>
          </h1>
          <p className="mt-5 max-w-lg text-[16px] leading-relaxed text-muted">
            Upload a video whose style you love and your raw footage. AI Koorpu studies the pace, captions, colour and energy, then
            cuts your clips the same way.
          </p>
        </section>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-8">
          <Card>
            {!jobId && <UploadSteps uploads={uploads} onStart={start} starting={starting} startError={startError} />}
            {jobId && !job && <div className="p-8 text-[13px] text-muted" aria-live="polite">Connecting…</div>}
            {jobId && job && !hasResult && <Progress job={job} logs={logs} onRestart={restart} connectionError={connectionError} />}
            {hasResult && <Result job={job} revising={revising} onRestart={restart} />}
          </Card>

          <aside className="lg:sticky lg:top-6">
            <Assistant
              messages={messages}
              onSend={send}
              canChat={hasResult && revisionsLeft > 0}
              busy={revising}
              revisionsLeft={revisionsLeft}
              hint={hint}
            />
          </aside>
        </div>
      </main>
    </div>
  );
}
