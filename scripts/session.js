// Test helper: when the server requires sign-in, start a demo guest session and send its cookie with every fetch.
export async function signInIfNeeded(base) {
  const me = await (await fetch(`${base}/api/me`)).json();
  if (!me.authRequired) return null;
  if (!me.demoMode) throw new Error('Sign-in is required and DEMO_MODE is off, so tests cannot sign in. Set DEMO_MODE=true.');
  const res = await fetch(`${base}/auth/guest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const cookie = (res.headers.get('set-cookie') || '').split(';')[0];
  if (!cookie) throw new Error('Guest sign-in did not return a session cookie.');
  const original = globalThis.fetch;
  globalThis.fetch = (url, opts = {}) => original(url, { ...opts, headers: { ...(opts.headers || {}), cookie } });
  console.log('(signed in as a demo guest for this test)');
  return cookie;
}
