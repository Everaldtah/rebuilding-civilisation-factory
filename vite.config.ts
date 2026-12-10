import { defineConfig } from 'vitest/config';

// The browser game (index.html + src/main.ts) builds with relative asset paths so dist/ works from any folder.
// Tests run the headless sim in node.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4096,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
