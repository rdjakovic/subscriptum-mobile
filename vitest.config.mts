import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    alias: {
      '@react-native-async-storage/async-storage': fileURLToPath(new URL('./test/async-storage-mock.ts', import.meta.url)),
    },
  },
});
