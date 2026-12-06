// A tiny client-side router (history API). Pages: / /showcase /pricing /about /signin /studio /edits /settings /terms /privacy /v/<token>.
import { useEffect, useState } from 'react';

const read = () => ({ path: window.location.pathname, search: window.location.search, hash: window.location.hash });

export function navigate(to, { replace = false } = {}) {
  if (to === window.location.pathname + window.location.search + window.location.hash) return;
  window.history[replace ? 'replaceState' : 'pushState']({}, '', to);
  window.dispatchEvent(new Event('koorpu:navigate'));
  // A new page starts at the top (anchors on the same page are handled by the browser).
  if (!replace && !to.includes('#')) window.scrollTo(0, 0);
}

export function useLocation() {
  const [loc, setLoc] = useState(read);
  useEffect(() => {
    const update = () => setLoc(read());
    window.addEventListener('popstate', update);
    window.addEventListener('koorpu:navigate', update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener('koorpu:navigate', update);
    };
  }, []);
  return loc;
}

/** <a> that navigates without a full page load (plain clicks only; Ctrl/⌘-click still opens a new tab). */
export function Link({ to, onClick, children, ...props }) {
  return (
    <a
      href={to}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(to);
      }}
      {...props}
    >
      {children}
    </a>
  );
}

export const queryParam = (search, name) => new URLSearchParams(search).get(name);
