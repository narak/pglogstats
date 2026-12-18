import { Suspense, lazy, useEffect } from 'react';
import { useSeason } from './components/Season';
import { Nav } from './components/Nav';
import { useData } from './lib/useData';
import { useReplayFullscreen } from './lib/useReplayFullscreen';
import { useHashRoute } from './lib/useHashRoute';
import { Dashboard } from './views/Dashboard';
import { FlightLog } from './views/FlightLog';

// Load charts and 3D rendering only on the routes that use them.
const FlightReplay = lazy(() => import('./replay/FlightReplay'));
const Analytics = lazy(() =>
  import('./views/Analytics').then((m) => ({ default: m.Analytics })),
);

export default function App() {
  const state = useData();
  const { route, navigate } = useHashRoute();
  const { page, fullscreen, enterFullscreen, exitFullscreen } = useReplayFullscreen(route.path);

  const season = useSeason(state.status === 'ready' ? state.data.derived : [], route.query);
  const showSites = route.path === '/analytics' && route.query.get('view') === 'sites';
  const selectedFlight = route.query.get('flight');
  useEffect(() => {
    if (state.status === 'ready' && !showSites) window.scrollTo(0, 0);
  }, [route.path, showSites, state.status]);

  useEffect(() => {
    if (state.status !== 'ready' || route.path !== '/flights' || !selectedFlight) return;
    // Reveal linked flights without scrolling back to the top on collapse.
    document.querySelector('.flight-row[aria-expanded="true"]')?.scrollIntoView({ block: 'center' });
  }, [route.path, selectedFlight, state.status]);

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
      {path !== '/flights/replay' && <Nav path={path} search={season.search} />}
      <main ref={page} className="page">
        {path === '/' && <Dashboard data={data} season={season} />}
        {path === '/flights/replay' ? (
          <Suspense fallback={<div className="empty">Loading replay…</div>}>
            <FlightReplay key={selectedFlight} flight={data.derived.find(f => f.flight.id === selectedFlight)}
              windowSeconds={data.windowSeconds} setWindowSeconds={data.setWindowSeconds}
              fullscreen={fullscreen} toggleFullscreen={fullscreen ? exitFullscreen : enterFullscreen}
              backHref={`#/flights?${route.query}`} />
          </Suspense>
        ) : path.startsWith('/flights') && (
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
