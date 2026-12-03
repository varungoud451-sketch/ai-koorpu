import { useState } from 'react';
import { ArrowLeft, Check, Loader2, UserRound, Info } from 'lucide-react';
import { LogoMark } from '../components/Logo.jsx';
import TimelineVisual from '../components/TimelineVisual.jsx';
import { GoogleG } from '../components/SignIn.jsx';
import { Link, navigate, queryParam } from '../lib/router.jsx';
import { guestSignIn } from '../lib/api.js';

const ERRORS = {
  google_not_configured: 'Google sign-in isn’t set up on this server yet.',
  google_cancelled: 'Sign-in was cancelled. You can try again whenever you’re ready.',
  expired: 'That sign-in link expired. Please try again.',
  google_failed: 'Google couldn’t complete the sign-in. Please try again.',
  google_unreachable: 'We couldn’t reach Google just now. Check your connection and try again.',
  email_unverified: 'Your Google email address isn’t verified yet. Verify it with Google, then try again.',
};

const PERKS = ['3 free edits, each with 5 revisions', 'Edits your whole footage in the reference’s style', 'Files deleted automatically within 2 hours'];

export default function SignInPage({ me, search, onSignedIn }) {
  const next = queryParam(search, 'next') || '/studio';
  const error = ERRORS[queryParam(search, 'error')];
  const [guestBusy, setGuestBusy] = useState(false);
  const [guestError, setGuestError] = useState(null);
  const googleReady = me?.googleConfigured;
  const freeEdits = me?.quota?.limit ?? 3;

  const continueAsGuest = async () => {
    setGuestBusy(true);
    setGuestError(null);
    try {
      const r = await guestSignIn(next);
      await onSignedIn();
      navigate(r.next || '/studio', { replace: true });
    } catch (err) {
      setGuestError(err.message);
      setGuestBusy(false);
    }
  };

  return (
    <main className="relative min-h-[calc(100vh-4rem)] overflow-hidden bg-white">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -top-48 -right-40 size-[620px] rounded-full bg-orange opacity-[0.14] blur-[120px]" />
        <div className="absolute -bottom-56 -left-48 size-[560px] rounded-full bg-blue opacity-[0.10] blur-[120px]" />
      </div>

      <div className="relative mx-auto grid max-w-[1200px] items-center gap-12 px-5 py-12 sm:px-8 sm:py-16 lg:grid-cols-[minmax(0,460px)_1fr] lg:gap-16 lg:py-20">
        {/* Sign-in card */}
        <section aria-labelledby="signin-title" className="animate-fade-up rounded-[24px] border border-line bg-white p-7 shadow-[var(--shadow-lift)] sm:p-10">
          <Link to="/" className="inline-flex items-center gap-1.5 rounded-md text-[13px] text-muted transition-colors hover:text-ink">
            <ArrowLeft size={15} strokeWidth={1.75} aria-hidden="true" /> Back to Home
          </Link>

          <LogoMark size={44} className="mt-8 drop-shadow-[0_8px_16px_rgba(35,71,255,0.18)]" />
          <h1 id="signin-title" className="mt-6 font-display text-[32px] leading-[1.08] font-bold tracking-[-0.035em] text-ink sm:text-[36px]">
            Sign in to start editing
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted">
            You get <span className="font-semibold text-ink">{freeEdits} free edits</span>. No card, no setup.
          </p>

          {error && (
            <p role="alert" className="mt-6 flex items-start gap-2.5 rounded-[12px] bg-canvas px-3.5 py-3 text-[13px] leading-relaxed text-ink">
              <Info size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-blue" aria-hidden="true" />
              {error}
            </p>
          )}

          <div className="mt-8 space-y-3">
            {googleReady ? (
              <a
                href={`/auth/google?next=${encodeURIComponent(next)}`}
                className="btn-secondary flex h-12 w-full items-center justify-center gap-3 rounded-[14px] text-[15px] font-medium"
              >
                <GoogleG /> Continue with Google
              </a>
            ) : (
              <div>
                <button
                  type="button"
                  disabled
                  aria-describedby="google-unavailable"
                  className="relative flex h-12 w-full cursor-not-allowed items-center justify-center gap-3 rounded-[14px] border border-dashed border-[#d9d2c9] bg-white text-[15px] font-medium text-faint"
                >
                  <span className="opacity-40 grayscale"><GoogleG /></span> Continue with Google
                  <span className="absolute right-3 hidden rounded-full bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted sm:inline">Not set up</span>
                </button>
                <p id="google-unavailable" className="mt-2 text-center text-[12px] text-muted">
                  {me?.demoMode ? 'Google isn’t set up yet. Use guest access below.' : 'Google sign-in isn’t set up on this server yet.'}
                </p>
              </div>
            )}

            {me?.demoMode && (
              <>
                <div className="flex items-center gap-3 py-1 text-[12px] text-faint" aria-hidden="true">
                  <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
                </div>
                <button
                  type="button"
                  onClick={continueAsGuest}
                  disabled={guestBusy}
                  className="flex h-12 w-full items-center justify-center gap-2.5 rounded-[14px] bg-orange-tint text-[15px] font-medium text-orange-ink transition-all duration-200 hover:-translate-y-px hover:bg-[#ffe6d6] disabled:cursor-wait disabled:hover:translate-y-0"
                >
                  {guestBusy ? <Loader2 size={17} strokeWidth={1.75} className="animate-spin" aria-hidden="true" /> : <UserRound size={17} strokeWidth={1.75} aria-hidden="true" />}
                  Continue as guest (demo)
                </button>
                <p className="text-center text-[12px] leading-relaxed text-muted">Try it without an account. Guest edits last for this browser session.</p>
                {guestError && <p role="alert" className="text-center text-[13px] text-danger">{guestError}</p>}
              </>
            )}
          </div>

          <p className="mt-8 border-t border-line pt-6 text-[12px] leading-relaxed text-muted">
            By continuing you agree to our{' '}
            <Link to="/terms" className="font-medium text-ink underline-offset-4 hover:underline">Terms</Link> and{' '}
            <Link to="/privacy" className="font-medium text-ink underline-offset-4 hover:underline">Privacy Policy</Link>.
          </p>
        </section>

        {/* Preview panel (desktop) */}
        <aside className="hidden animate-fade-up [animation-delay:120ms] lg:block" aria-hidden="true">
          <div className="rounded-[28px] border border-line bg-canvas/80 p-10 backdrop-blur">
            <p className="text-[13px] font-semibold tracking-[0.08em] text-orange-ink uppercase">What you’ll get</p>
            <p className="mt-3 max-w-[440px] font-display text-[28px] leading-[1.15] font-bold tracking-[-0.03em] text-ink">
              Your footage, cut to the rhythm of an edit you love.
            </p>
            <ul className="mt-6 space-y-3">
              {PERKS.map((p) => (
                <li key={p} className="flex items-center gap-2.5 text-[14px] text-muted">
                  <span className="flex size-5 items-center justify-center rounded-full bg-blue-tint text-blue">
                    <Check size={12} strokeWidth={2.5} />
                  </span>
                  {p}
                </li>
              ))}
            </ul>
            <div className="mt-12 scale-[0.92] origin-top-left">
              <TimelineVisual />
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}
