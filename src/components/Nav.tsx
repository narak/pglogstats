interface NavProps {
  path: string;
  search: string;
}

const LINKS: { path: string; label: string }[] = [
  { path: '/', label: 'Dashboard' },
  { path: '/flights', label: 'Flights' },
  { path: '/analytics', label: 'Analytics' },
];

export function Nav({ path, search }: NavProps) {
  return (
    <header className="nav">
      <div className="nav-inner">
        <a href="#/" className="brand" aria-label="PgLogStats home">
          <svg className="brand-mark" viewBox="0 0 36 36" fill="none" stroke="currentColor" aria-hidden="true">
            <path d="M2 19C5 2 31 2 34 19Q18 9 2 19Z" strokeWidth="1.8" />
            <path d="M3 18L18 30L33 18M11 15L18 30L25 15M11 15L13 7M25 15L23 7M18 14V6" />
            <path d="M18 26L21 29L18 32L15 29Z" fill="currentColor" />
          </svg>
          <span className="wordmark">PgLogStats</span>
        </a>
        <nav className="nav-links">
          {LINKS.map((l) => {
            const active = l.path === '/' ? path === '/' : path.startsWith(l.path);
            return (
              <a
                key={l.path}
                aria-current={active ? 'page' : undefined}
                href={`#${l.path}${l.path === '/flights' ? '' : search}`}
                className={active ? 'nav-link active' : 'nav-link'}
              >
                {l.label}
              </a>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
