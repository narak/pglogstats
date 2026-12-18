import { useEffect, useRef, type RefObject } from 'react';
import { roamHelp } from './roam';

interface Props {
  duration: number;
  seek: (seconds: number) => void;
  skip: (delta: number) => void;
  togglePlay: () => void;
  changeSpeed: (direction: number) => void;
  toggleFullscreen: () => void;
  toggleInfo: () => void;
  toggleTrail: () => void;
  settings: RefObject<HTMLDialogElement>;
  backHref: string;
}

const shortcuts = [
  ['Space / K', 'Play or pause'],
  ['← / →', 'Seek 5 seconds'],
  ['Shift + ← / →', 'Seek 30 seconds'],
  ['J / L', 'Seek 10 seconds'],
  ['Home / End', 'Go to takeoff or landing'],
  ['0 – 9', 'Jump to 0% – 90%'],
  ['↓ / ↑', 'Slower or faster'],
  ['I', 'Hide or show flight data'],
  ['T', 'Trail only or full route'],
  ['O', 'Open display options'],
  ['F', 'Toggle browser fullscreen'],
  ['?', 'Show keyboard shortcuts'],
  ['Esc', 'Close dialog, exit fullscreen or return to log'],
];

export function Shortcuts({ duration, seek, skip, togglePlay, changeSpeed, toggleFullscreen, toggleInfo, toggleTrail, settings, backHref }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      if (document.querySelector('.replay dialog[open]')) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, select, textarea'))) return;
      const key = event.key.toLowerCase();
      if (key === ' ' && target instanceof HTMLButtonElement) return;
      if (event.repeat && [' ', 'k', 'f', 'i', 't', 'o', '?', 'escape'].includes(key)) {
        event.preventDefault();
        return;
      }
      switch (key) {
        case ' ':
        case 'k': togglePlay(); break;
        case 'arrowleft': skip(event.shiftKey ? -30 : -5); break;
        case 'arrowright': skip(event.shiftKey ? 30 : 5); break;
        case 'j': skip(-10); break;
        case 'l': skip(10); break;
        case 'home': seek(0); break;
        case 'end': seek(duration); break;
        case 'arrowdown': changeSpeed(-1); break;
        case 'arrowup': changeSpeed(1); break;
        case 'f': toggleFullscreen(); break;
        case 'i': toggleInfo(); break;
        case 't': toggleTrail(); break;
        case 'o': settings.current?.showModal(); break;
        case '?': dialog.current?.showModal(); break;
        case 'escape':
          if (document.fullscreenElement) return;
          window.location.hash = backHref;
          break;
        default:
          if (!/^[0-9]$/.test(key)) return;
          seek(duration * Number(key) / 10);
      }
      event.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [duration, seek, skip, togglePlay, changeSpeed, toggleFullscreen, toggleInfo, toggleTrail, settings, backHref]);

  return <>
    <button className="replay-tool" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)"
      onClick={() => dialog.current?.showModal()}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="1" y="5" width="22" height="14" rx="2" />
        <path d="M5 9h1m3 0h1m3 0h1m3 0h1M5 12h1m3 0h1m3 0h1m3 0h1M8 15h8" />
      </svg>
    </button>
    <dialog className="replay-dialog" ref={dialog} aria-label="Keyboard shortcuts">
      <header><h2>Keyboard shortcuts</h2>
        <button onClick={() => dialog.current?.close()} aria-label="Close keyboard shortcuts">×</button>
      </header>
      <dl className="shortcut-list">
        {shortcuts.map(([keys, label]) => <div key={keys}><dt>{label}</dt><dd><kbd>{keys}</kbd></dd></div>)}
      </dl>
      <h3>Free roam</h3>
      <p className="muted">Turn off Follow pilot with the crosshair button to explore the map.</p>
      <dl className="shortcut-list">
        {roamHelp.map(([keys, label]) => <div key={keys}><dt>{label}</dt><dd><kbd>{keys}</kbd></dd></div>)}
      </dl>
    </dialog>
  </>;
}
