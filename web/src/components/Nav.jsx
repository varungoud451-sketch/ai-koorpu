export default function Nav() {
  return (
    <header className="border-b border-line">
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8" aria-label="Main">
        <a href="/" className="flex items-baseline gap-1.5 text-[17px] tracking-tight" aria-label="AI Koorpu home">
          <span className="font-normal text-faint">AI</span>
          <span className="font-semibold text-ink">Koorpu</span>
          <span className="ml-1 font-telugu text-[12px] text-muted" lang="te">కూర్పు</span>
        </a>
        <span className="hidden text-[13px] text-muted sm:block">AI video editor that follows a reference</span>
      </nav>
    </header>
  );
}
