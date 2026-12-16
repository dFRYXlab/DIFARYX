import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { resolveRuntimeConfigFromEnv } from './src/config/runtimeConfig.ts'

export default defineConfig(({ command, mode, isPreview }) => {
  if (command === 'build' && !isPreview) {
    const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env }
    const { config, error } = resolveRuntimeConfigFromEnv(env, true)
    if (error) throw new Error(`DIFARYX production configuration: ${error}`)
    console.info(`[DIFARYX build] Workspace data mode: ${config.mode}`)
  }
  return {
  plugins: [react()],
  resolve: {
    extensions: ['.js', '.jsx', '.ts', '.tsx', '.json'],
  },
  optimizeDeps: {
    // This repository contains bundled tools, nested application artifacts, and
    // documentation HTML. Letting Vite's default crawl discover every HTML file
    // blocks the initial module response while it scans non-application trees.
    entries: ['index.html'],
    // `DIFARYX-demo/real-app` is a junction back to this repository. Disable
    // automatic discovery so Vite cannot recurse through that workspace loop
    // during dev-server startup; imports still resolve on demand.
    noDiscovery: true,
    // With discovery disabled, prebundle the static application entry
    // dependencies explicitly. In particular, this keeps lucide-react from
    // issuing one development-module request per icon before React can mount.
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-dev-runtime',
      'react/jsx-runtime',
      'react-router',
      'react-router-dom',
      'lucide-react',
      'recharts',
      'clsx',
      'tailwind-merge',
      '@vercel/speed-insights/react',
    ],
    holdUntilCrawlEnd: false,
  },
  server: {
    proxy: {
      '/api': 'http://localhost:3001',
    },
    watch: {
      // The `DIFARYX-demo/real-app` junction (where present) points back into
      // this repository. Ignore only that junction path: a broad
      // `**/DIFARYX-demo/**` glob also matches this repository's own root
      // (C:\DIFARYX-demo\**), which made chokidar ignore the entire app and
      // silently disabled source watching and HMR.
      followSymlinks: false,
      ignored: [
        '**/.venv/**',
        '**/venv/**',
        '**/server/python/**',
        '**/DIFARYX-demo/real-app/**',
      ],
    },
  },
  test: {
    include: ['src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.{idea,git,cache,output,temp}/**',
      '**/DIFARYX-demo/real-app/**',
      // These existing files are standalone tsx scripts executed by npm test,
      // not Vitest suites.
      'src/evidence/__tests__/evidenceAdapters.test.ts',
      'src/utils/__tests__/localStorageSafe.test.ts',
      'src/utils/__tests__/signalParser.test.ts',
      'src/utils/__tests__/techniqueDatasetAdapters.test.ts',
      'src/agents/ramanAgent/__tests__/ramanPhaseIdentification.test.ts',
      'src/agents/xrdAgent/__tests__/codMatching.test.ts',
      'src/agents/xrdAgent/__tests__/spinelMillerIndexing.test.ts',
      'src/engines/fusionEngine/__tests__/consistencyRegistry.test.ts',
      'src/engines/fusionEngine/__tests__/fusionEngine.test.ts',
      'src/engines/fusionEngine/__tests__/uiFusionWiring.test.ts',
      'src/engines/fusionEngine/__tests__/crossTechTruthfulness.test.ts',
    ],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, '/')

          if (
            normalizedId.includes('node_modules/clsx/') ||
            normalizedId.includes('node_modules/tailwind-merge/')
          ) {
            return 'ui-vendor'
          }
          if (
            normalizedId.includes('node_modules/react/') ||
            normalizedId.includes('node_modules/react-dom/') ||
            normalizedId.includes('node_modules/react-router/') ||
            normalizedId.includes('node_modules/react-router-dom/')
          ) {
            return 'react'
          }
          if (normalizedId.includes('node_modules/lucide-react')) {
            return 'icons'
          }
        },
      },
    },
    chunkSizeWarningLimit: 1000,
  },
  }
})
