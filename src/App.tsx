import { Suspense, lazy, useEffect } from 'react';
import { useSeason } from './components/Season';
import { Nav } from './components/Nav';
import { useData } from './lib/useData';
import { useHashRoute } from './lib/useHashRoute';
import { Dashboard } from './views/Dashboard';
import { FlightLog } from './views/FlightLog';

// Analytics pulls in Recharts, the heaviest dependency. Load it on demand so the
// Dashboard and Flight Log don't pay for the charting bundle up front.
const Analytics = lazy(() =>
  import('./views/Analytics').then((m) => ({ default: m.Analytics })),
);

export default function App() {
  const state = useData();
  const { route, navigate } = useHashRoute();

  const season = useSeason(state.status === 'ready' ? state.data.derived : [], route.query);
  const showSites = route.path === '/analytics' && route.query.get('view') === 'sites';
  const selectedFlight = route.query.get('flight');
  useEffect(() => {
    if (state.status !== 'ready') return;
    // Individual records can be well below the initial log viewport.
    const row = selectedFlight && document.querySelector('.flight-row[aria-expanded="true"]');
    if (row) row.scrollIntoView({ block: 'center' });
    else if (!showSites) window.scrollTo(0, 0);
  }, [route.path, selectedFlight, showSites, state.status]);

  if (state.status === 'loading') {
    return <div className="center-screen">Loading flight data…</div>;
  }
  if (state.status === 'error') {
    return (
      <div className="center-screen">
        <div>
          <p role="alert">Could not load flight data.</p>
          <p className="muted mono">{state.message}</p>
          <button onClick={() => window.location.reload()}>Try again</button>
        </div>
      </div>
    );
  }

  const { data } = state;
  const path = route.path;
  const isKnown =
    path === '/' || path.startsWith('/flights') || path.startsWith('/analytics');

  return (
    <div className="app">
      <Nav path={path} search={season.search} />
      <main className="page">
        {path === '/' && <Dashboard data={data} season={season} />}
        {path.startsWith('/flights') && (
          <FlightLog data={data} route={route} navigate={navigate} />
        )}
        {path.startsWith('/analytics') && (
          <Suspense fallback={<div className="empty">Loading analytics…</div>}>
            <Analytics data={data} season={season} showSites={showSites} navigate={navigate} />
          </Suspense>
        )}
        {!isKnown && <div className="empty">Page not found.</div>}
      </main>
    </div>
  );
}
