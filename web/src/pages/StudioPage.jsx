import { useCallback, useEffect, useRef, useState } from 'react';
import UploadArea from '../components/UploadArea.jsx';
import Progress from '../components/Progress.jsx';
import Result from '../components/Result.jsx';
import ChatDock from '../components/ChatDock.jsx';
import { OutOfEditsCard } from '../components/SignIn.jsx';
import { Link } from '../lib/router.jsx';
import { useUploads } from '../lib/useUploads.js';
import { useJob } from '../lib/useJob.js';
import NotifyCard, { DEFAULT_PREFS, prefsErrors, prefsFromServer, prefsPayload } from '../components/NotifyCard.jsx';
import NotesCard from '../components/NotesCard.jsx';
import UpgradeModal from '../components/UpgradeModal.jsx';
import MusicPicker, { NO_MUSIC } from '../components/MusicPicker.jsx';
import { StyleSwitch, SkillChooser } from '../components/SkillChooser.jsx';
import BrowserNotifyCard from '../components/BrowserNotifyCard.jsx';
import { jobNotification, showBrowserNotification } from '../lib/browserNotify.js';
import { getConfig, getNotifySettings, getSkills, sendChat, startJob } from '../lib/api.js';

export const JOB_KEY = 'koorpu:job';
const chatKey = (id) => `koorpu:chat:${id}`;
const scrollTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });

/** The editor: upload → progress → result + assistant. Only reachable when signed in (or sign-in is off). */
export default function StudioPage({ me, refreshMe }) {
  const uploads = useUploads();
  const [jobId, setJobId] = useState(() => localStorage.getItem(JOB_KEY));
  const { job, logs, trace, connectionError } = useJob(jobId);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState(null);
  const [messages, setMessages] = useState([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [unread, setUnread] = useState(false);
  const [options, setOptions] = useState({ outputLength: 'footage', allowInternet: false });
  const [sources, setSources] = useState(null);
  const [notify, setNotify] = useState(DEFAULT_PREFS);
  const [notifyMeta, setNotifyMeta] = useState({ accountEmail: '', guest: false, whatsappReady: null });
  const [saveNotifyDefault, setSaveNotifyDefault] = useState(true);
  const [notifyTouched, setNotifyTouched] = useState(false);
  const [notes, setNotes] = useState('');
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [music, setMusic] = useState(NO_MUSIC);
  // Style source: the uploaded reference, or one of the user's Style Skills (Creator). /studio?skill=<id> preselects one.
  const [style, setStyle] = useState(() => {
    const id = new URLSearchParams(window.location.search).get('skill');
    return id && /^[a-f0-9]{12}$/.test(id) ? { source: 'skill', skillId: id } : { source: 'reference', skillId: null };
  });
  const [skillsState, setSkillsState] = useState(null);
  const [skillUpgrade, setSkillUpgrade] = useState(false);
  const closeSkillUpgrade = useCallback(() => setSkillUpgrade(false), []);
  const [musicUpgrade, setMusicUpgrade] = useState(null); // plan id when "My Music" is locked
  const closeMusicUpgrade = useCallback(() => setMusicUpgrade(null), []);
  const notesLocked = me?.features?.editing_notes?.allowed === false;
  const closeUpgrade = useCallback(() => setUpgradeOpen(false), []);

  // Notification defaults from Settings (Google users: their Google email).
  useEffect(() => {
    getNotifySettings()
      .then((s) => {
        setNotify(prefsFromServer(s.prefs));
        setNotifyMeta({ accountEmail: s.accountEmail, guest: s.guest, whatsappReady: s.channels?.whatsapp !== 'none' });
      })
      .catch(() => {});
  }, []);

  // "Request changes" from an emailed watch link opens that job (/studio?job=<id>); the server still checks it's yours.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('job');
    if (id && /^[a-z0-9-]{8,64}$/i.test(id)) {
      setJobId(id);
      setChatOpen(true);
      window.history.replaceState(null, '', '/studio');
    }
  }, []);

  useEffect(() => {
    getSkills()
      .then((s) => {
        setSkillsState(s);
        setStyle((st) => {
          if (st.source !== 'skill') return st;
          if (!s.canUse) return { source: 'reference', skillId: null };
          const ready = s.skills.filter((k) => k.status === 'ready');
          return { source: 'skill', skillId: ready.some((k) => k.id === st.skillId) ? st.skillId : ready[0]?.id || null };
        });
      })
      .catch(() => setSkillsState({ skills: [], canUse: false, requiredPlan: 'creator' }));
    if (new URLSearchParams(window.location.search).get('skill')) window.history.replaceState(null, '', '/studio');
  }, []);

  const pickStyle = (source) => {
    if (source === 'skill' && skillsState && !skillsState.canUse) return setSkillUpgrade(true);
    if (source === 'reference') return setStyle({ source, skillId: null });
    const ready = (skillsState?.skills || []).filter((k) => k.status === 'ready');
    setStyle({ source, skillId: style.skillId || ready[0]?.id || null });
  };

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

  // A remembered job that expired (or belongs to someone else): start fresh.
  useEffect(() => {
    if (!jobId) return;
    fetch(`/api/jobs/${jobId}`).then((r) => r.status === 404 && setJobId(null)).catch(() => {});
  }, [jobId]);

  const openChat = useCallback((open) => {
    setChatOpen(open);
    if (open) setUnread(false);
  }, []);

  const start = async () => {
    if (Object.keys(prefsErrors(notify)).length) {
      setNotifyTouched(true);
      setStartError('Please check the Notify me details above.');
      return;
    }
    if (music.source === 'track' && !music.trackId) {
      setStartError('Choose a track for the background music, or pick Generated or No music.');
      return;
    }
    setStarting(true);
    setStartError(null);
    try {
      const draftId = await uploads.getDraftId();
      const { jobId: id } = await startJob(draftId, { ...options, notes: notesLocked ? '' : notes.trim(), notify: prefsPayload(notify), saveNotifyDefaults: saveNotifyDefault, music, ...(style.source === 'skill' ? { style } : {}) });
      setJobId(id);
      setNotes('');
      refreshMe();
      scrollTop();
    } catch (err) {
      setStartError(err.message);
      if (err.status === 402 && err.data?.feature === 'skills') {
        setSkillUpgrade(true);
        refreshMe();
      } else if (err.status === 402 && err.data?.feature === 'music.upload') {
        setMusicUpgrade(err.data.requiredPlan || 'pro');
        refreshMe();
      } else if (err.status === 402) {
        setUpgradeOpen(true);
        refreshMe();
      }
    } finally {
      setStarting(false);
    }
  };

  const restart = () => {
    if (jobId) localStorage.removeItem(chatKey(jobId));
    uploads.reset();
    setJobId(null);
    setChatBusy(false);
    refreshMe();
    scrollTop();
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

  // The assistant explains any request from the notes that could not be done (once per edit).
  const review = job?.brief?.review;
  useEffect(() => {
    if (!jobId || !review) return;
    const key = `koorpu:brief-told:${jobId}`;
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
    const missed = review.filter((r) => r.status === 'not_possible');
    if (!missed.length) return;
    const lines = missed.map((r) => `• “${r.request}”: ${r.reason || 'not possible in this edit.'}`).join('\n');
    setMessages((m) => [...m, { role: 'assistant', text: `I couldn’t do everything from your notes:\n${lines}\nTell me if you’d like something else instead.` }]);
    setUnread(true);
  }, [jobId, review]);
  // Browser notification when the edit (or a revision) finishes, needs approval or fails, if the user allowed it.
  const prevJob = useRef(null);
  useEffect(() => {
    if (!job) return;
    const note = jobNotification(prevJob.current, job);
    prevJob.current = { id: job.id, status: job.status, version: job.version };
    if (note) showBrowserNotification(note.title, note.body, { tag: `koorpu-${job.id}` });
  }, [job]);

  useEffect(() => {
    if (hasResult) refreshMe();
  }, [hasResult, refreshMe]);
  const outOfEdits = me?.quota?.limited && me.quota.left <= 0;
  const working = job && ['running', 'queued', 'awaiting_approval'].includes(job.status);
  const revising = hasResult && (working || chatBusy);
  const revisionsLeft = hasResult ? Math.max(0, 5 - (job.revisions || 0)) : null;

  let hint = 'Hi! Upload a reference and your raw folder. Once your first edit is ready, tell me what to change and I’ll make a new version.';
  if (jobId && !hasResult) hint = 'I’m making your first edit now. When it’s ready, tell me what to change: pacing, captions, colour, music energy.';
  if (hasResult) hint = revisionsLeft ? 'Your edit is ready. What should I change? Try a suggestion below or describe it in your own words.' : 'You’ve used all 5 revisions for this edit. Start a new edit to keep going.';

  let heading = { eyebrow: 'Studio', title: style.source === 'skill' ? 'One upload. One edit in your own style.' : 'Two uploads. One edit that feels like the reference.' };
  if (jobId && !hasResult) heading = { eyebrow: 'In progress', title: 'Sit back. The cutting is happening.' };
  if (hasResult) heading = { eyebrow: 'Done', title: 'Compare, download, refine.' };

  return (
    <>
      <main id="start" className="min-h-[calc(100vh-4rem)] bg-canvas py-14 sm:py-20" aria-labelledby="start-title">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <div className="mb-10 max-w-[680px] sm:mb-12">
            <p className="text-[13px] font-semibold tracking-[0.08em] text-blue uppercase">{heading.eyebrow}</p>
            <h1 id="start-title" className="mt-3 font-display text-[32px] leading-[1.1] font-bold tracking-[-0.035em] text-balance text-ink sm:text-[40px]">
              {heading.title}
            </h1>
            {me?.quota?.limited && !jobId && (
              <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1 text-[13px] text-muted">
                <span className={`size-1.5 rounded-full ${me.quota.left ? 'bg-success' : 'bg-danger'}`} aria-hidden="true" />
                {me.quota.left} of {me.quota.limit} edits left
                {me.quota.left > 0 && (me.quota.watermark
                  ? <> · next edit has the AI Koorpu watermark · <Link to="/pricing" className="font-medium text-orange-ink hover:underline">Remove for ₹25</Link></>
                  : <> · no watermark</>)}
              </p>
            )}
          </div>

          {!jobId && outOfEdits && <OutOfEditsCard limit={me.quota.limit} paid={me.quota.credits?.some((c) => c.plan !== 'free')} />}
          {!jobId && !outOfEdits && (
            <UploadArea uploads={uploads} onStart={start} starting={starting} startError={startError} options={options} onOptionsChange={setOptions} sources={sources}
              notesCard={<NotesCard value={notes} onChange={setNotes} locked={notesLocked} onLocked={() => setUpgradeOpen(true)} />}
              styleSwitch={<StyleSwitch value={style.source} onChange={pickStyle} locked={skillsState ? !skillsState.canUse : false} requiredPlan={skillsState?.requiredPlan || 'creator'} />}
              skillMode={style.source === 'skill'}
              skillChosen={Boolean(style.skillId)}
              skillCard={<SkillChooser skills={skillsState ? skillsState.skills : null} value={style.skillId} onChange={(id) => setStyle({ source: 'skill', skillId: id })} />}
              musicCard={<MusicPicker value={music} onChange={(v) => { setMusic(v); if (startError) setStartError(null); }} onLocked={setMusicUpgrade} />}
              notifyCard={
                <NotifyCard
                  value={notify}
                  onChange={(v) => {
                    setNotify(v);
                    if (startError) setStartError(null);
                  }}
                  showErrors={notifyTouched}
                  accountEmail={notifyMeta.accountEmail}
                  guest={notifyMeta.guest}
                  whatsappReady={notifyMeta.whatsappReady}
                  saveDefault={saveNotifyDefault}
                  onSaveDefaultChange={setSaveNotifyDefault}
                />
              }
            />
          )}
          {jobId && !job && <div className="rounded-[20px] border border-line bg-white p-10 text-[14px] text-muted" aria-live="polite">Connecting…</div>}
          {working && <BrowserNotifyCard className="mb-5" />}
          {jobId && job && !hasResult && <Progress job={job} logs={logs} trace={trace} onRestart={restart} connectionError={connectionError} />}
          {hasResult && <Result job={job} trace={trace} revising={revising} onRestart={restart} onOpenChat={() => openChat(true)} demo={Boolean(me?.demoMode)} />}
        </div>
      </main>

      <UpgradeModal open={upgradeOpen} onClose={closeUpgrade} />
      <UpgradeModal open={skillUpgrade} onClose={closeSkillUpgrade} feature="Style Skills" requiredPlan="creator" demo={Boolean(me?.demoMode)} />
      <UpgradeModal open={Boolean(musicUpgrade)} onClose={closeMusicUpgrade} feature="Your own music" requiredPlan={musicUpgrade || 'pro'} demo={Boolean(me?.demoMode)} />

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
    </>
  );
}
