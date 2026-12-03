import { useEffect, useRef, useState } from 'react';
import { LogOut, Settings, Film, Sparkles } from 'lucide-react';
import { Wordmark } from './Logo.jsx';
import { Link, navigate } from '../lib/router.jsx';
import { signOut } from '../lib/api.js';

function Avatar({ user, size = 32 }) {
  const initial = (user.name || user.email || '?').trim()[0]?.toUpperCase();
  const style = { width: size, height: size };
  return user.picture ? (
    <img src={user.picture} alt="" referrerPolicy="no-referrer" style={style} className="rounded-full border border-line object-cover" />
  ) : (
    <span style={style} className="flex items-center justify-center rounded-full bg-blue-tint text-[13px] font-semibold text-blue">
      {initial}
    </span>
  );
}

function MenuLink({ to, icon: Icon, children, onDone }) {
  return (
    <Link to={to} onClick={onDone} className="flex items-center gap-2.5 rounded-[10px] px-3 py-2 text-[13px] text-ink hover:bg-canvas">
      <Icon size={15} strokeWidth={1.75} className="text-muted" aria-hidden="true" />
      {children}
    </Link>
  );
}

function AccountMenu({ me }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const user = me.user;
  const guest = user.kind === 'guest';

  useEffect(() => {
    if (!open) return;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`Account menu for ${user.name}`}
        className="flex items-center gap-2 rounded-full p-1 transition-colors hover:bg-canvas sm:pr-3"
      >
        <Avatar user={user} />
        <span className="hidden max-w-[140px] truncate text-[13px] font-medium text-ink sm:block">{user.name}</span>
      </button>
      {open && (
        <div role="menu" className="absolute top-12 right-0 w-72 animate-fade-in rounded-[16px] border border-line bg-white p-2 shadow-[var(--shadow-float)]">
          <div className="flex items-center gap-3 px-3 py-3">
            <Avatar user={user} size={40} />
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold text-ink">{user.name}</p>
              <p className="truncate text-[12px] text-muted">{guest ? 'Demo guest (this browser only)' : user.email}</p>
            </div>
          </div>
          <div className="mx-3 mb-2 rounded-[12px] bg-canvas px-3 py-2.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium text-ink">{guest ? 'Demo' : 'Free plan'}</span>
              {me.quota?.limited && <span className="text-muted">{me.quota.left} of {me.quota.limit} edits left</span>}
            </div>
            {me.quota?.limited && (
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#ece7e1]">
                <div className="h-full rounded-full bg-orange" style={{ width: `${(me.quota.left / me.quota.limit) * 100}%` }} />
              </div>
            )}
          </div>
          <MenuLink to="/settings" icon={Settings} onDone={() => setOpen(false)}>Settings</MenuLink>
          <MenuLink to="/edits" icon={Film} onDone={() => setOpen(false)}>My edits</MenuLink>
          <MenuLink to="/#pricing" icon={Sparkles} onDone={() => setOpen(false)}>Upgrade</MenuLink>
          <div className="my-1 border-t border-line" />
          <button
            type="button"
            role="menuitem"
            onClick={async () => {
              await signOut().catch(() => {});
              localStorage.removeItem('koorpu:job');
              window.location.href = '/';
            }}
            className="flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-[13px] text-ink hover:bg-canvas"
          >
            <LogOut size={15} strokeWidth={1.75} className="text-muted" aria-hidden="true" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export default function Nav({ me, onStart, minimal = false }) {
  const signedIn = Boolean(me?.user);
  const guest = me?.user?.kind === 'guest';
  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-white/80 backdrop-blur-md">
      <nav className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-3 px-5 sm:px-8" aria-label="Main">
        <div className="flex items-center gap-3">
          <Link to="/" aria-label="AI Koorpu home" className="rounded-lg">
            <Wordmark />
          </Link>
          {guest && (
            <span className="rounded-full bg-orange-tint px-2.5 py-1 text-[11px] font-semibold tracking-[0.04em] text-orange-ink uppercase">Demo mode</span>
          )}
        </div>
        {!minimal && (
          <div className="flex items-center gap-2 sm:gap-3">
            {!signedIn && (
              <>
                <Link to="/#how" className="hidden rounded-md px-2 text-[14px] text-muted transition-colors hover:text-ink md:block">
                  How it works
                </Link>
                <Link to="/#pricing" className="hidden rounded-md px-2 text-[14px] text-muted transition-colors hover:text-ink md:block">
                  Pricing
                </Link>
              </>
            )}
            {signedIn ? (
              <>
                <Link to="/studio" className="hidden rounded-md px-2 text-[14px] font-medium text-ink hover:text-orange-ink sm:block">
                  Studio
                </Link>
                <AccountMenu me={me} />
              </>
            ) : (
              <>
                {me?.authRequired && (
                  <Link to="/signin" className="btn-secondary inline-flex h-9 items-center rounded-[10px] px-3.5 text-[13px] font-medium">
                    Sign in
                  </Link>
                )}
                <button type="button" onClick={onStart} className="btn-primary inline-flex h-9 items-center rounded-[10px] px-4 text-[13px] font-medium">
                  Start free
                </button>
              </>
            )}
          </div>
        )}
      </nav>
    </header>
  );
}

export { Avatar };
export const goToStudio = (me) => navigate(me?.canUseStudio ? '/studio' : '/signin?next=%2Fstudio');
