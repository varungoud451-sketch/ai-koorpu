import { Wordmark } from './Logo.jsx';

export default function Nav() {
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
          <a href="#start" className="btn-primary inline-flex h-9 items-center rounded-[10px] px-4 text-[13px] font-medium">
            Start editing
          </a>
        </div>
      </nav>
    </header>
  );
}
