import { useEffect, useState } from 'react';
import { prepareTrack, type Track } from '../shared/replay';

// Keep only the most recent track so preview → replay → log reuses one download.
let last: { id: string; track: Track } | undefined;

export function useTrack(id?: string) {
  const [track, setTrack] = useState(() => last?.id === id ? last?.track : undefined);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!id || last?.id === id) return;
    const controller = new AbortController();
    fetch(`${import.meta.env.BASE_URL}tracks/${Date.parse(id)}.json`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Missing track');
        return response.json();
      })
      .then(rows => {
        if (controller.signal.aborted) return;
        const track = prepareTrack(rows);
        last = { id, track };
        setTrack(track);
      })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [id]);
  return { track, error };
}
