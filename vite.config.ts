import { replayAssets } from './cli/replay';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so the SPA works under any GitHub Pages sub-path.
export default defineConfig({
  base: './',
  plugins: [react(), replayAssets()],
});
