import { defineConfig } from 'vitest/config';

// Unit tests only cover modules that do not import `vscode` (blame parsing, margin text, click detection).
export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts'],
    environment: 'node',
  },
});
