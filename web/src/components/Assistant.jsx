import { useEffect, useRef, useState } from 'react';
import { ArrowUp, MessageSquare } from 'lucide-react';
import { Card, Tag, ICON } from './ui.jsx';

const SUGGESTIONS = ['Make the cuts faster', 'Use bigger captions', 'Match the reference music energy'];

export default function Assistant({ messages, onSend, canChat, busy, revisionsLeft, hint }) {
  const [text, setText] = useState('');
  const list = useRef(null);

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages, busy]);

  const send = (msg) => {
    const m = msg.trim();
    if (!m || !canChat || busy) return;
    onSend(m);
    setText('');
  };
  const disabled = !canChat || busy;

  return (
    <Card className="flex h-[min(640px,calc(100vh-8rem))] min-h-[420px] flex-col" aria-label="Assistant">
      <header className="flex items-center justify-between border-b border-line px-5 py-4">
        <div className="flex items-center gap-2">
          <MessageSquare {...ICON} className="text-muted" aria-hidden="true" />
          <h2 className="text-[14px] font-medium text-ink">Assistant</h2>
        </div>
        {revisionsLeft != null && <Tag>{revisionsLeft} of 5 revisions left</Tag>}
      </header>

      <div ref={list} className="flex-1 space-y-3 overflow-y-auto px-5 py-5" aria-live="polite">
        {messages.length === 0 && (
          <div className="pt-6 text-center">
            <p className="text-[13px] leading-relaxed text-muted">{hint}</p>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`flex animate-fade-in ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-[12px] px-3.5 py-2.5 text-[13px] leading-relaxed ${
                m.role === 'user' ? 'bg-ink text-white' : m.error ? 'border border-line text-danger' : 'border border-line text-ink'
              }`}
            >
              {m.text}
              {m.version && <Tag className="ml-2 border-accent/30 text-accent">v{m.version}</Tag>}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex justify-start" aria-label="Assistant is working">
            <div className="flex items-center gap-1 rounded-[12px] border border-line px-3.5 py-3">
              {[0, 1, 2].map((i) => (
                <span key={i} className="size-1.5 animate-pulse-dot rounded-full bg-muted" style={{ animationDelay: `${i * 160}ms` }} />
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-line p-4">
        <div className="mb-3 flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              disabled={disabled}
              onClick={() => send(s)}
              className="rounded-full border border-line px-3 py-1.5 text-[12px] text-ink transition-colors hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:text-faint disabled:hover:border-line"
            >
              {s}
            </button>
          ))}
        </div>
        <form
          className="flex items-end gap-2 rounded-[10px] border border-line px-3 py-2 transition-colors focus-within:border-accent"
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
        >
          <label htmlFor="chat-input" className="sr-only">Ask for a change</label>
          <textarea
            id="chat-input"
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
            placeholder={canChat ? 'Ask for a change…' : 'Available after your first edit'}
            className="max-h-28 min-h-6 flex-1 resize-none bg-transparent py-1 text-[13px] text-ink outline-none placeholder:text-faint disabled:cursor-not-allowed"
          />
          <button
            type="submit"
            disabled={disabled || !text.trim()}
            className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent text-white transition-colors hover:bg-[#244ae0] disabled:bg-line disabled:text-faint"
            aria-label="Send"
          >
            <ArrowUp size={15} strokeWidth={1.75} />
          </button>
        </form>
      </div>
    </Card>
  );
}
