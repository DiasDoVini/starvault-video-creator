import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { offline } from './src/sw/plugin.ts'

// GitHub Pages serves the site from /<repository>/. BASE_PATH changes that for forks and custom domains.
export default defineConfig(({ command, isPreview }) => ({
  base: process.env.BASE_PATH ?? (command === 'build' || isPreview ? '/starvault-video-creator/' : '/'),
  plugins: [react(), offline()],
  server: { port: 5173, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 20000 },
}))
