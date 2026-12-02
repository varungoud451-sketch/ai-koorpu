import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { Wordmark } from './Logo.jsx';
import { signOut } from '../lib/api.js';

function Avatar({ user }) {
  const initial = (user.name || user.email || '?').trim()[0]?.toUpperCase();
  return user.picture ? (
    <img src={user.picture} alt="" referrerPolicy="no-referrer" className="size-8 rounded-full border border-line object-cover" />
  ) : (
    <span className="flex size-8 items-center justify-center rounded-full bg-blue-tint text-[13px] font-semibold text-blue">{initial}</span>
  );
}

export default function Nav({ me }) {
  const [open, setOpen] = useState(false);
  const user = me?.user;
  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-white/80 backdrop-blur-md">
      <nav className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-5 sm:px-8" aria-label="Main">
        <a href="/" aria-label="AI Koorpu home" className="rounded-lg">
          <Wordmark />
        </a>
        <div className="flex items-center gap-2 sm:gap-6">
          <a href="#how" className="hidden rounded-md text-[14px] text-muted transition-colors hover:text-ink sm:block">
            How it works
          </a>
          {me?.authEnabled && !user && (
            <a href="/auth/google" className="hidden rounded-md text-[14px] font-medium text-ink hover:text-blue sm:block">
              Sign in
            </a>
          )}
          {user ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                aria-expanded={open}
                aria-label={`Account: ${user.name}`}
                className="flex items-center gap-2 rounded-full py-1 pr-1 pl-1 hover:bg-canvas sm:pr-3"
              >
                <Avatar user={user} />
                <span className="hidden max-w-[140px] truncate text-[13px] font-medium text-ink sm:block">{user.name}</span>
              </button>
              {open && (
                <div className="absolute top-12 right-0 w-64 animate-fade-in rounded-[14px] border border-line bg-white p-2 shadow-[var(--shadow-float)]">
                  <div className="px-3 py-2">
                    <p className="truncate text-[13px] font-medium text-ink">{user.name}</p>
                    <p className="truncate text-[12px] text-muted">{user.email}</p>
                    {me.quota?.limited && (
                      <p className="mt-2 text-[12px] text-muted">
                        {me.quota.left} of {me.quota.limit} free edits left
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await signOut().catch(() => {});
                      localStorage.removeItem('koorpu:job');
                      window.location.href = '/';
                    }}
                    className="flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-[13px] text-ink hover:bg-canvas"
                  >
                    <LogOut size={15} strokeWidth={1.75} aria-hidden="true" /> Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <a href="#start" className="btn-primary inline-flex h-9 items-center rounded-[10px] px-4 text-[13px] font-medium">
              Start editing
            </a>
          )}
        </div>
      </nav>
    </header>
  );
}
