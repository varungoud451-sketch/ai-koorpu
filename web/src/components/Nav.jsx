import { useEffect, useRef, useState } from 'react';
import { LogOut, Settings, Film, Sparkles, Menu, X, Music, Wand2 } from 'lucide-react';
import { Wordmark } from './Logo.jsx';
import { Link, navigate } from '../lib/router.jsx';
import { signOut } from '../lib/api.js';
import { GoogleG } from './SignIn.jsx';

// One click to Google's account chooser when Google sign-in is set up; otherwise the sign-in page (guest access).
function GoogleSignInLink({ me, path, className, children }) {
  const next = path && !['/', '/signin'].includes(path) ? path : '/studio';
  return me?.googleConfigured ? (
    <a href={`/auth/google?next=${encodeURIComponent(next)}`} className={className}>{children}</a>
  ) : (
    <Link to={`/signin?next=${encodeURIComponent(next)}`} className={className}>{children}</Link>
  );
}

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
              <span className="font-medium text-ink">{guest ? 'Demo' : `${me.planLabel || 'Free'} plan`}</span>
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
          <MenuLink to="/music" icon={Music} onDone={() => setOpen(false)}>My Music</MenuLink>
          <MenuLink to="/skills" icon={Wand2} onDone={() => setOpen(false)}>Style Skills</MenuLink>
          <MenuLink to="/pricing" icon={Sparkles} onDone={() => setOpen(false)}>Upgrade</MenuLink>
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

const PAGES = [
  ['/', 'Home'],
  ['/showcase', 'Showcase'],
  ['/pricing', 'Pricing'],
  ['/about', 'About'],
];

export default function Nav({ me, onStart, minimal = false, path = '/' }) {
  const signedIn = Boolean(me?.user);
  const guest = me?.user?.kind === 'guest';
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [path]);
  useEffect(() => {
    if (!menuOpen) return;
    const esc = (e) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-white/80 backdrop-blur-md">
      <nav className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-3 px-5 sm:px-8" aria-label="Main">
        <div className="flex items-center gap-3">
          <Link to="/" aria-label="AI Koorpu home" className="rounded-lg">
            <Wordmark />
          </Link>
          {guest && (
            <span className="hidden rounded-full bg-orange-tint px-2.5 py-1 text-[11px] font-semibold tracking-[0.04em] text-orange-ink uppercase sm:inline">Demo mode</span>
          )}
        </div>
        {!minimal && (
          <ul className="hidden items-center gap-1 lg:flex">
            {PAGES.map(([to, label]) => {
              const active = path === to;
              return (
                <li key={to}>
                  <Link to={to} aria-current={active ? 'page' : undefined}
                    className={`rounded-full px-3.5 py-2 text-[14px] transition-colors ${active ? 'bg-canvas font-medium text-ink' : 'text-muted hover:text-ink'}`}>
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {!minimal && (
          <div className="flex items-center gap-2 sm:gap-3">
            {signedIn ? (
              <>
                <Link to="/studio" className={`hidden rounded-md px-2 text-[14px] font-medium hover:text-orange-ink sm:block ${path === '/studio' ? 'text-orange-ink' : 'text-ink'}`}>
                  Studio
                </Link>
                <AccountMenu me={me} />
              </>
            ) : (
              <>
                {me?.authRequired && (
                  <GoogleSignInLink me={me} path={path} className="btn-secondary hidden h-9 items-center gap-2 rounded-[10px] px-3.5 text-[13px] font-medium sm:inline-flex">
                    <GoogleG size={16} /> Sign in with Google
                  </GoogleSignInLink>
                )}
                <button type="button" onClick={onStart} className="btn-primary inline-flex h-9 items-center rounded-[10px] px-4 text-[13px] font-medium">
                  Start free
                </button>
              </>
            )}
            <button type="button" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen} aria-controls="mobile-menu" aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              className="flex size-10 items-center justify-center rounded-full text-ink hover:bg-canvas lg:hidden">
              {menuOpen ? <X size={20} strokeWidth={1.75} aria-hidden="true" /> : <Menu size={20} strokeWidth={1.75} aria-hidden="true" />}
            </button>
          </div>
        )}
      </nav>
      {!minimal && menuOpen && (
        <div id="mobile-menu" className="animate-fade-in border-t border-line bg-white lg:hidden">
          <ul className="mx-auto max-w-[1200px] px-3 py-3 sm:px-6">
            {[...PAGES, ...(signedIn ? [['/studio', 'Studio'], ['/edits', 'My edits'], ['/music', 'My Music'], ['/skills', 'Style Skills']] : [])].map(([to, label]) => (
              <li key={to}>
                <Link to={to} aria-current={path === to ? 'page' : undefined}
                  className={`block rounded-[12px] px-3 py-3 text-[16px] ${path === to ? 'bg-canvas font-semibold text-ink' : 'text-ink hover:bg-canvas'}`}>
                  {label}
                </Link>
              </li>
            ))}
            {!signedIn && me?.authRequired && (
              <li className="mt-2 border-t border-line px-3 pt-4 pb-1">
                <GoogleSignInLink me={me} path={path} className="btn-secondary flex h-11 items-center justify-center gap-2.5 rounded-[12px] text-[15px] font-medium">
                  <GoogleG /> Sign in with Google
                </GoogleSignInLink>
              </li>
            )}
          </ul>
        </div>
      )}
    </header>
  );
}

export { Avatar };
export const goToStudio = (me) => navigate(me?.canUseStudio ? '/studio' : '/signin?next=%2Fstudio');
