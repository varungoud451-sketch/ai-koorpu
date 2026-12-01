import { useCallback, useEffect, useState } from 'react';
import Nav from './components/Nav.jsx';
import Hero from './components/Hero.jsx';
import UploadArea from './components/UploadArea.jsx';
import Progress from './components/Progress.jsx';
import Result from './components/Result.jsx';
import ChatDock from './components/ChatDock.jsx';
import { HowItWorks, Footer } from './components/Sections.jsx';
import { useUploads } from './lib/useUploads.js';
import { useJob } from './lib/useJob.js';
import { getConfig, sendChat, startJob } from './lib/api.js';

const JOB_KEY = 'koorpu:job';
const chatKey = (id) => `koorpu:chat:${id}`;
const scrollToStart = () => document.getElementById('start')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

export default function App() {
  const uploads = useUploads();
  const [jobId, setJobId] = useState(() => localStorage.getItem(JOB_KEY));
  const { job, logs, connectionError } = useJob(jobId);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState(null);
  const [messages, setMessages] = useState([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [unread, setUnread] = useState(false);
  const [options, setOptions] = useState({ outputLength: 'footage', allowInternet: false });
  const [sources, setSources] = useState(null);

  useEffect(() => {
    getConfig().then((c) => setSources(c.assetSources || [])).catch(() => setSources(null));
  }, []);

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

  const openChat = useCallback((open) => {
    setChatOpen(open);
    if (open) setUnread(false);
  }, []);

  const start = async () => {
    setStarting(true);
    setStartError(null);
    try {
      const draftId = await uploads.getDraftId();
      const { jobId: id } = await startJob(draftId, options);
      setJobId(id);
      requestAnimationFrame(scrollToStart);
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
    requestAnimationFrame(scrollToStart);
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
      setUnread((u) => u || !document.querySelector('[aria-label="Assistant"][role="dialog"]'));
    }
  };

  const hasResult = job?.version >= 1;
  const working = job && ['running', 'queued', 'awaiting_approval'].includes(job.status);
  const revising = hasResult && (working || chatBusy);
  const revisionsLeft = hasResult ? Math.max(0, 5 - (job.revisions || 0)) : null;

  let hint = 'Hi! Upload a reference and your raw folder. Once your first edit is ready, tell me what to change and I’ll make a new version.';
  if (jobId && !hasResult) hint = 'I’m making your first edit now. When it’s ready, tell me what to change: pacing, captions, colour, music energy.';
  if (hasResult) hint = revisionsLeft ? 'Your edit is ready. What should I change? Try a suggestion below or describe it in your own words.' : 'You’ve used all 5 revisions for this edit. Start a new edit to keep going.';

  let heading = { eyebrow: 'Start here', title: 'Two uploads. One edit that feels like the reference.' };
  if (jobId && !hasResult) heading = { eyebrow: 'In progress', title: 'Sit back. The cutting is happening.' };
  if (hasResult) heading = { eyebrow: 'Done', title: 'Compare, download, refine.' };

  return (
    <div className="min-h-screen bg-white">
      <a href="#start" className="sr-only z-50 focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:rounded-[10px] focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:shadow-lg">
        Skip to upload
      </a>
      <Nav />
      <main>
        <Hero />

        <section id="start" className="scroll-mt-16 border-y border-line bg-canvas py-20 sm:py-28" aria-labelledby="start-title">
          <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
            <div className="mb-10 max-w-[640px] sm:mb-12">
              <p className="text-[13px] font-semibold tracking-[0.08em] text-blue uppercase">{heading.eyebrow}</p>
              <h2 id="start-title" className="mt-3 font-display text-[32px] leading-[1.1] font-bold tracking-[-0.035em] text-balance text-ink sm:text-[40px]">
                {heading.title}
              </h2>
            </div>

            {!jobId && (
              <UploadArea
                uploads={uploads}
                onStart={start}
                starting={starting}
                startError={startError}
                options={options}
                onOptionsChange={setOptions}
                sources={sources}
              />
            )}
            {jobId && !job && <div className="rounded-[20px] border border-line bg-white p-10 text-[14px] text-muted" aria-live="polite">Connecting…</div>}
            {jobId && job && !hasResult && <Progress job={job} logs={logs} onRestart={restart} connectionError={connectionError} />}
            {hasResult && <Result job={job} revising={revising} onRestart={restart} onOpenChat={() => openChat(true)} />}
          </div>
        </section>

        <HowItWorks />
      </main>
      <Footer />

      <ChatDock
        open={chatOpen}
        onOpenChange={openChat}
        messages={messages}
        onSend={send}
        canChat={hasResult && revisionsLeft > 0 && !revising}
        busy={revising}
        editing={Boolean(jobId) && !hasResult && working}
        revisionsLeft={revisionsLeft}
        hint={hint}
        unread={unread}
      />
    </div>
  );
}
