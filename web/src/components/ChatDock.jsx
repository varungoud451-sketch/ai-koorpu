import { useEffect, useRef, useState } from 'react';
import { ArrowUp, MessageCircle, X } from 'lucide-react';
import { LogoMark } from './Logo.jsx';

const SUGGESTIONS = ['Make the cuts faster', 'Use bigger captions', 'Match the reference music energy'];

function Status({ canChat, busy, editing }) {
  const [dot, text] = busy
    ? ['bg-orange animate-dot', 'Working on your change…']
    : canChat
      ? ['bg-success', 'Ready for changes']
      : editing
        ? ['bg-orange animate-dot', 'Making your first edit']
        : ['bg-faint', 'Waiting for your first edit'];
  return (
    <p className="flex items-center gap-1.5 text-[12px] text-muted">
      <span className={`size-1.5 rounded-full ${dot}`} aria-hidden="true" />
      {text}
    </p>
  );
}

export default function ChatDock({ open, onOpenChange, messages, onSend, canChat, busy, editing, revisionsLeft, hint, unread }) {
  const [text, setText] = useState('');
  const list = useRef(null);
  const inputRef = useRef(null);
  const launcher = useRef(null);
  const disabled = !canChat || busy;

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages, busy, open]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 60);
    const onKey = (e) => e.key === 'Escape' && onOpenChange(false);
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
      launcher.current?.focus();
    };
  }, [open, onOpenChange]);

  const send = (msg) => {
    const m = msg.trim();
    if (!m || disabled) return;
    onSend(m);
    setText('');
  };

  return (
    <>
      {/* Launcher */}
      {!open && (
        <div className="fixed right-4 bottom-4 z-40 flex items-center gap-3 sm:right-8 sm:bottom-8">
          {canChat && !messages.length && (
            <div className="hidden animate-fade-up rounded-[14px] border border-line bg-white px-4 py-2.5 text-[13px] text-ink shadow-[var(--shadow-float)] sm:block">
              Want changes? <span className="font-medium text-orange-ink">Ask me.</span>
            </div>
          )}
          <button
            ref={launcher}
            type="button"
            onClick={() => onOpenChange(true)}
            aria-label="Open assistant"
            className={`btn-primary relative flex size-12 items-center justify-center rounded-full shadow-[var(--shadow-float)] sm:size-14 ${canChat ? 'animate-pulse-ring' : ''}`}
          >
            <MessageCircle size={22} strokeWidth={1.75} aria-hidden="true" />
            {unread && <span className="absolute top-0.5 right-0.5 size-3.5 rounded-full border-2 border-white bg-blue" aria-label="New reply" />}
          </button>
        </div>
      )}

      {/* Slide-over */}
      {open && (
        <>
          <div className="fixed inset-0 z-40 animate-fade-in bg-ink/20 backdrop-blur-[2px]" onClick={() => onOpenChange(false)} aria-hidden="true" />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Assistant"
            className="fixed inset-y-0 right-0 z-50 flex w-full animate-slide-in flex-col border-l border-line bg-white shadow-[-24px_0_60px_-24px_rgba(11,18,32,.25)] sm:inset-y-3 sm:right-3 sm:w-[420px] sm:rounded-[20px] sm:border"
          >
            <header className="flex items-center gap-3 border-b border-line px-5 py-4">
              <LogoMark size={34} />
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-[16px] font-semibold tracking-[-0.01em] text-ink">Assistant</h2>
                <Status canChat={canChat} busy={busy} editing={editing} />
              </div>
              {revisionsLeft != null && (
                <span className="rounded-full bg-canvas px-2.5 py-1 text-[11px] font-medium text-muted">{revisionsLeft}/5 left</span>
              )}
              <button type="button" onClick={() => onOpenChange(false)} className="rounded-[10px] p-2 text-muted hover:bg-canvas hover:text-ink" aria-label="Close assistant">
                <X size={18} strokeWidth={1.75} />
              </button>
            </header>

            <div ref={list} className="scroll-soft flex-1 space-y-4 overflow-y-auto bg-canvas/50 px-5 py-6" aria-live="polite">
              <div className="flex gap-2.5">
                <LogoMark size={24} className="mt-0.5 shrink-0" />
                <div className="max-w-[85%] rounded-[16px] rounded-tl-[6px] border border-line bg-white px-4 py-3 text-[14px] leading-relaxed text-ink shadow-[0_1px_2px_rgba(11,18,32,.04)]">
                  {hint}
                </div>
              </div>
              {messages.map((m, i) =>
                m.role === 'user' ? (
                  <div key={i} className="flex animate-fade-up justify-end">
                    <div className="max-w-[85%] rounded-[16px] rounded-tr-[6px] bg-ink px-4 py-3 text-[14px] leading-relaxed text-white">{m.text}</div>
                  </div>
                ) : (
                  <div key={i} className="flex animate-fade-up gap-2.5">
                    <LogoMark size={24} className="mt-0.5 shrink-0" />
                    <div
                      className={`max-w-[85%] rounded-[16px] rounded-tl-[6px] border bg-white px-4 py-3 text-[14px] leading-relaxed whitespace-pre-line shadow-[0_1px_2px_rgba(11,18,32,.04)] ${
                        m.error ? 'border-danger/30 text-[#9b2417]' : 'border-line text-ink'
                      }`}
                    >
                      {m.text}
                      {m.version && (
                        <span className="mt-2 flex items-center gap-1.5 text-[12px] font-medium text-orange-ink">
                          <span className="size-1.5 rounded-full bg-orange" aria-hidden="true" /> Version {m.version} is ready
                        </span>
                      )}
                    </div>
                  </div>
                ),
              )}
              {busy && (
                <div className="flex gap-2.5" aria-label="Assistant is working">
                  <LogoMark size={24} className="mt-0.5 shrink-0" />
                  <div className="flex items-center gap-1.5 rounded-[16px] rounded-tl-[6px] border border-line bg-white px-4 py-3.5">
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="size-1.5 animate-dot rounded-full bg-muted" style={{ animationDelay: `${i * 150}ms` }} />
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-line bg-white p-4">
              <div className="mb-3 flex flex-wrap gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={disabled}
                    onClick={() => send(s)}
                    className="rounded-full border border-line bg-white px-3 py-1.5 text-[12px] font-medium text-ink transition-all hover:-translate-y-px hover:border-orange hover:bg-orange-tint hover:text-orange-ink disabled:cursor-not-allowed disabled:text-faint disabled:hover:translate-y-0 disabled:hover:border-line disabled:hover:bg-white"
                  >
                    {s}
                  </button>
                ))}
              </div>
              <form
                className="flex items-end gap-2 rounded-[14px] border border-line bg-white py-2 pr-2 pl-4 transition-all focus-within:border-orange focus-within:shadow-[0_0_0_4px_rgba(255,106,43,.12)]"
                onSubmit={(e) => {
                  e.preventDefault();
                  send(text);
                }}
              >
                <label htmlFor="chat-input" className="sr-only">Ask for a change</label>
                <textarea
                  id="chat-input"
                  ref={inputRef}
                  rows={1}
                  value={text}
                  disabled={disabled}
                  maxLength={500}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      send(text);
                    }
                  }}
                  placeholder={canChat ? 'Describe a change…' : busy ? 'Working on it…' : 'Available after your first edit'}
                  className="max-h-32 min-h-6 flex-1 resize-none bg-transparent py-1.5 text-[14px] text-ink outline-none placeholder:text-faint disabled:cursor-not-allowed"
                />
                <button
                  type="submit"
                  disabled={disabled || !text.trim()}
                  className="btn-primary flex size-9 shrink-0 items-center justify-center rounded-[10px]"
                  aria-label="Send"
                >
                  <ArrowUp size={17} strokeWidth={2} />
                </button>
              </form>
              <p className="mt-2 text-center text-[11px] text-faint">Each change makes a new version. Up to 5 per edit.</p>
            </div>
          </aside>
        </>
      )}
    </>
  );
}
