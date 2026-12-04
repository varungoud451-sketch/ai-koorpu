import { useEffect, useId, useRef, useState } from 'react';
import { Mic, Square, Lock, PenLine, Plus, Check } from 'lucide-react';
import { Card } from './ui.jsx';

export const NOTE_MAX = 1000;
export const noteLength = (t) => [...t].length; // characters as people count them (same count as the server)
const clip = (t) => (noteLength(t) > NOTE_MAX ? [...t].slice(0, NOTE_MAX).join('') : t);

const CHIPS = ['Remove pauses and mistakes', 'Bigger captions', 'Add a strong hook', 'Keep it under 60 seconds', 'Highlight key numbers'];

// Voice input languages (the browser's speech service). Labels in their own script.
const VOICE_LANGS = [
  ['en-IN', 'English'],
  ['te-IN', 'తెలుగు'],
  ['hi-IN', 'हिन्दी'],
  ['ta-IN', 'தமிழ்'],
  ['kn-IN', 'ಕನ್ನಡ'],
  ['ml-IN', 'മലയാളം'],
  ['mr-IN', 'मराठी'],
  ['bn-IN', 'বাংলা'],
  ['gu-IN', 'ગુજરાતી'],
  ['pa-IN', 'ਪੰਜਾਬੀ'],
];
const LANG_KEY = 'koorpu:voice-lang';
const SpeechRecognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

const joinText = (base, add) => {
  const a = base.replace(/\s+$/, '');
  const b = add.trim();
  if (!a) return b;
  if (!b) return base;
  return `${a}${/[.!?।॥,;:]$/.test(a) ? ' ' : '. '}${b}`;
};

/** Speech to text in Indian languages; the transcript lands in the notes box for editing. */
function useVoice(onText) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const rec = useRef(null);
  useEffect(() => () => rec.current?.abort(), []);

  const start = (lang, base) => {
    if (!SpeechRecognition) return;
    setError('');
    const r = new SpeechRecognition();
    r.lang = lang;
    r.interimResults = true;
    r.continuous = true;
    r.onresult = (e) => {
      let said = '';
      for (let i = 0; i < e.results.length; i++) said += e.results[i][0].transcript;
      onText(joinText(base, said));
    };
    r.onerror = (e) => {
      const msg = {
        'not-allowed': 'Microphone access is blocked. Allow it from the icon in the address bar and try again.',
        'service-not-allowed': 'Microphone access is blocked. Allow it from the icon in the address bar and try again.',
        'no-speech': 'I didn’t hear anything. Tap the microphone and speak again.',
        network: 'Voice input needs an internet connection.',
        'language-not-supported': 'This browser can’t listen in that language yet. Try another language or type.',
      }[e.error];
      if (msg) setError(msg);
    };
    r.onend = () => setListening(false);
    rec.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };
  const stop = () => rec.current?.stop();
  return { supported: Boolean(SpeechRecognition), listening, error, start, stop };
}

/**
 * "Notes for the editor (optional)". locked: the plan doesn't include notes (paid-only switch on) — the card shows a Pro
 * badge, and any attempt to use it calls onLocked (opens the upgrade modal).
 */
export default function NotesCard({ value, onChange, locked = false, onLocked }) {
  const ids = { title: useId(), desc: useId(), box: useId(), count: useId(), lang: useId() };
  const [lang, setLang] = useState(() => localStorage.getItem(LANG_KEY) || 'en-IN');
  const set = (t) => onChange(clip(t));
  const voice = useVoice(set);
  const len = noteLength(value);
  const guard = (fn) => (...a) => (locked ? onLocked?.() : fn(...a));

  return (
    <Card className="p-5 sm:p-8" aria-labelledby={ids.title}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-[10px] bg-orange-tint text-orange-ink">
            <PenLine size={16} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <h2 id={ids.title} className="text-[16px] font-semibold text-ink">
            Notes for the editor <span className="font-normal text-muted">(optional)</span>
          </h2>
          {locked && (
            <span className="inline-flex items-center gap-1 rounded-full bg-ink px-2 py-0.5 text-[11px] font-semibold tracking-[0.04em] text-white uppercase">
              <Lock size={11} strokeWidth={2} aria-hidden="true" /> Pro
            </span>
          )}
        </div>
      </div>
      <p id={ids.desc} className="mt-2 text-[13px] leading-relaxed text-muted">
        Tell the editor what matters to you, in English or any Indian language. Your notes beat the reference style; the length setting and safety rules still apply.
      </p>

      <div className="relative mt-4">
        <label htmlFor={ids.box} className="sr-only">Notes for the editor</label>
        <textarea
          id={ids.box}
          rows={4}
          value={value}
          readOnly={locked}
          onFocus={locked ? (e) => { e.target.blur(); onLocked?.(); } : undefined}
          onChange={(e) => set(e.target.value)}
          placeholder="Keep the part about pricing, remove the intro, use bigger captions, make the ending punchy."
          aria-describedby={`${ids.desc} ${ids.count}`}
          className={`block min-h-[120px] w-full resize-y rounded-[14px] border border-line bg-white px-4 pt-3 pb-12 text-[15px] leading-relaxed text-ink outline-none transition-shadow placeholder:text-faint focus:border-blue focus:shadow-[0_0_0_4px_rgba(35,71,255,.12)] ${locked ? 'cursor-pointer bg-canvas' : ''}`}
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 px-3 pb-2.5">
          <div className="pointer-events-auto flex items-center gap-1.5">
            {voice.supported && (
              <>
                <button
                  type="button"
                  onClick={guard(() => (voice.listening ? voice.stop() : voice.start(lang, value)))}
                  aria-pressed={voice.listening}
                  aria-label={voice.listening ? 'Stop voice input' : 'Speak your notes'}
                  className={`flex size-9 items-center justify-center rounded-full transition-colors ${voice.listening ? 'animate-pulse bg-danger text-white' : 'bg-orange-tint text-orange-ink hover:bg-orange hover:text-white'}`}
                >
                  {voice.listening ? <Square size={14} strokeWidth={2} fill="currentColor" aria-hidden="true" /> : <Mic size={17} strokeWidth={1.75} aria-hidden="true" />}
                </button>
                <label htmlFor={ids.lang} className="sr-only">Voice language</label>
                <select
                  id={ids.lang}
                  value={lang}
                  disabled={voice.listening}
                  onChange={(e) => {
                    setLang(e.target.value);
                    localStorage.setItem(LANG_KEY, e.target.value);
                  }}
                  onMouseDown={locked ? (e) => { e.preventDefault(); onLocked?.(); } : undefined}
                  className="h-8 rounded-[9px] border border-line bg-white px-2 text-[12px] text-ink outline-none focus:border-blue"
                >
                  {VOICE_LANGS.map(([code, label]) => (
                    <option key={code} value={code}>{label}</option>
                  ))}
                </select>
                {voice.listening && <span className="text-[12px] text-danger" aria-live="polite">Listening…</span>}
              </>
            )}
          </div>
          <span id={ids.count} className={`text-[12px] tabular-nums ${len >= NOTE_MAX ? 'text-danger' : 'text-faint'}`} aria-live="polite">
            {len}/{NOTE_MAX}
          </span>
        </div>
      </div>
      {voice.error && <p role="alert" className="mt-2 text-[12px] text-danger">{voice.error}</p>}
      {!voice.supported && <p className="mt-2 text-[12px] text-faint">Voice input works in Chrome and Edge.</p>}

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Examples to add">
        {CHIPS.map((c) => {
          const used = value.toLowerCase().includes(c.toLowerCase());
          return (
            <button
              key={c}
              type="button"
              disabled={used && !locked}
              onClick={guard(() => set(joinText(value, c)))}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors ${used ? 'border-orange/40 bg-orange-tint text-orange-ink' : 'border-line bg-white text-ink hover:border-orange/50 hover:bg-orange-tint'}`}
            >
              {used ? <Check size={13} strokeWidth={2} aria-hidden="true" /> : <Plus size={13} strokeWidth={2} aria-hidden="true" />}
              {c}
            </button>
          );
        })}
      </div>
    </Card>
  );
}
