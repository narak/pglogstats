import { useEffect, useMemo, useState } from 'react';
import { deriveAll } from '../shared/domain';
import { DEFAULT_WINDOW, RATE_WINDOWS, type RateWindow, type DerivedFlight, type Flight, type Site } from '../shared/types';

interface RawData {
  flights: Flight[];
  sites: Site[];
}

export interface AppData extends RawData {
  derived: DerivedFlight[];
  windowSeconds: RateWindow;
  setWindowSeconds: (seconds: RateWindow) => void;
}

type State<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: T };

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url}: ${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

const WINDOW_KEY = 'pglogstats.rateWindow';

function savedWindow(): RateWindow {
  try {
    const seconds = Number(localStorage.getItem(WINDOW_KEY));
    return RATE_WINDOWS.find((w) => w === seconds) ?? DEFAULT_WINDOW;
  } catch {
    return DEFAULT_WINDOW;
  }
}

// App loads the flight summaries and site catalog once for all views.
// useTrack fetches the individual GPS fixes when a preview or replay opens.
export function useData(): State<AppData> {
  const [windowSeconds, setWindowSeconds] = useState(savedWindow);
  const [state, setState] = useState<State<RawData>>({ status: 'loading' });

  useEffect(() => {
    const base = import.meta.env.BASE_URL;
    Promise.all([
      fetchJson<Flight[]>(`${base}data/flights.json`),
      fetchJson<Site[]>(`${base}data/sites.json`),
    ])
      .then(([flights, sites]) => {
        setState({ status: 'ready', data: { flights, sites } });
      })
      .catch((err: unknown) =>
        setState({
          status: 'error',
          message: err instanceof Error ? err.message : String(err),
        }),
      );
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(WINDOW_KEY, String(windowSeconds));
    } catch {
      // The setting still works in memory when storage is unavailable.
    }
  }, [windowSeconds]);

  return useMemo(() => {
    if (state.status !== 'ready') return state;
    const derived = deriveAll(state.data.flights, state.data.sites, windowSeconds);
    return { status: 'ready', data: { ...state.data, derived, windowSeconds, setWindowSeconds } };
  }, [state, windowSeconds]);
}
