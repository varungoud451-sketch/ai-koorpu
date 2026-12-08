import { useCallback, useEffect, useState } from 'react';
import Nav, { goToStudio } from './components/Nav.jsx';
import Hero from './components/Hero.jsx';
import { HowItWorks, Footer } from './components/Sections.jsx';
import { AboutPage, CtaBand, Features, HomeFaq, NotFoundPage, PricingPage, PricingSection, ShowcasePage, ShowcasePreview } from './pages/MarketingPages.jsx';
import { AdminPaymentsPage, PaymentReviewPage } from './pages/PaymentAdminPages.jsx';
import SignInPage from './pages/SignInPage.jsx';
import StudioPage from './pages/StudioPage.jsx';
import { EditsPage, SettingsPage, LegalPage } from './pages/AccountPages.jsx';
import WatchPage from './pages/WatchPage.jsx';
import MusicPage from './pages/MusicPage.jsx';
import SkillsPage from './pages/SkillsPage.jsx';
import ReplayPage from './pages/ReplayPage.jsx';
import { getMe } from './lib/api.js';
import { WhatsAppOnboarding } from './components/WhatsAppSetup.jsx';
import { navigate, queryParam, useLocation } from './lib/router.jsx';

// Pages that need a signed-in user (the server enforces this too).
const PROTECTED = ['/studio', '/edits', '/music', '/skills', '/settings'];

function HomePage({ onStart, me, refreshMe }) {
  return (
    <main>
      <Hero onStart={onStart} />
      <HowItWorks />
      <Features />
      <ShowcasePreview />
      <PricingSection onStart={onStart} me={me} refreshMe={refreshMe} />
      <HomeFaq />
      <CtaBand onStart={onStart} />
    </main>
  );
}

export default function App() {
  const { path, search, hash } = useLocation();
  const [me, setMe] = useState(null);
  const refreshMe = useCallback(() => getMe().then(setMe).catch(() => setMe({ authRequired: true, user: null, canUseStudio: false })), []);

  useEffect(() => {
    refreshMe();
    const onSignedOut = () => refreshMe();
    window.addEventListener('koorpu:signed-out', onSignedOut);
    return () => window.removeEventListener('koorpu:signed-out', onSignedOut);
  }, [refreshMe]);

  const isProtected = PROTECTED.includes(path);

  // Guards: signed-out visitors can't open app pages; signed-in users skip the sign-in page.
  useEffect(() => {
    if (!me) return;
    if (isProtected && !me.canUseStudio) navigate(`/signin?next=${encodeURIComponent(path + search)}`, { replace: true });
    if (path === '/signin' && me.canUseStudio) navigate(queryParam(search, 'next') || '/studio', { replace: true });
  }, [me, path, search, isProtected]);

  // Scroll to #how / #pricing on Home, or to the top on page changes.
  useEffect(() => {
    const t = setTimeout(() => {
      const el = hash && document.getElementById(hash.slice(1));
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else window.scrollTo({ top: 0 });
    }, 30);
    return () => clearTimeout(t);
  }, [path, hash]);

  // Keep the edit counter fresh when moving between pages.
  useEffect(() => {
    if (isProtected) refreshMe();
  }, [path, isProtected, refreshMe]);

  const onStart = () => goToStudio(me);
  const waiting = !me && (isProtected || path === '/signin');

  let page;
  if (waiting) page = <main className="min-h-[calc(100vh-4rem)]" aria-busy="true" />;
  else if (path === '/signin') page = <SignInPage me={me} search={search} onSignedIn={refreshMe} />;
  else if (isProtected && !me.canUseStudio) page = <main className="min-h-[calc(100vh-4rem)]" aria-busy="true" />;
  else if (path === '/studio') page = <StudioPage me={me} refreshMe={refreshMe} />;
  else if (path === '/edits') page = <EditsPage />;
  else if (path === '/music') page = <MusicPage me={me} />;
  else if (path === '/skills') page = <SkillsPage me={me} />;
  else if (path === '/settings') page = <SettingsPage me={me} refreshMe={refreshMe} />;
  else if (/^\/v\/[A-Za-z0-9_-]{10,64}$/.test(path)) page = <WatchPage token={path.slice(3)} />;
  else if (path === '/replay') page = <ReplayPage />;
  else if (path === '/terms') page = <LegalPage kind="terms" />;
  else if (path === '/privacy') page = <LegalPage kind="privacy" />;
  else if (path === '/showcase') page = <ShowcasePage onStart={onStart} />;
  else if (path === '/pricing') page = <PricingPage onStart={onStart} me={me} refreshMe={refreshMe} search={search} />;
  else if (path === '/about') page = <AboutPage onStart={onStart} />;
  else if (/^\/payment-review\/[\w-]{20,64}$/.test(path)) page = <PaymentReviewPage token={path.split('/')[2]} />;
  else if (path === '/admin/payments') page = <AdminPaymentsPage />;
  else if (path === '/' || path === '') page = <HomePage onStart={onStart} me={me} refreshMe={refreshMe} />;
  else page = <NotFoundPage />;

  const showFooter = !['/studio', '/signin'].includes(path);

  return (
    <div className="min-h-screen bg-white">
      <a href="#main-content" className="sr-only z-50 focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:rounded-[10px] focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:shadow-lg">
        Skip to content
      </a>
      <Nav me={me} onStart={onStart} minimal={path === '/signin'} path={path} />
      <div id="main-content">{page}</div>
      {showFooter && <Footer />}
      {path !== '/signin' && <WhatsAppOnboarding me={me} refreshMe={refreshMe} />}
    </div>
  );
}
