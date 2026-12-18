import { useEffect, useRef, useState } from 'react';

// Browser fullscreen is opt-in and ends when leaving the replay.
export function useReplayFullscreen(path: string) {
  const page = useRef<HTMLElement>(null);
  const [fullscreen, setFullscreen] = useState(false);

  function enterFullscreen() {
    if (document.fullscreenEnabled && page.current) {
      void page.current.requestFullscreen().catch(() => {});
    }
  }

  function exitFullscreen() {
    if (document.fullscreenElement && document.fullscreenElement === page.current) {
      void document.exitFullscreen();
    }
  }

  useEffect(() => {
    if (path !== '/flights/replay') exitFullscreen();
  }, [path]);

  useEffect(() => {
    const sync = () => setFullscreen(!!page.current && document.fullscreenElement === page.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  return { page, fullscreen, enterFullscreen, exitFullscreen };
}
