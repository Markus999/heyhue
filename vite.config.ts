import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const newRelicBrowserAgentAvailable = fs.existsSync(path.resolve(__dirname, 'node_modules/@newrelic/browser-agent'))

export default defineConfig(({ command }) => ({
  plugins: [react()],
  define: {
    __NEWRELIC_BROWSER_AGENT_AVAILABLE__: JSON.stringify(newRelicBrowserAgentAvailable),
  },
  server: {
    host: true,
    https: command === 'serve' ? httpsConfigForDevServer() : undefined,
    fs: {
      deny: ['server/**'],
    },
  },
}))

function httpsConfigForDevServer() {
  const certPath = path.resolve(__dirname, 'certs/dev-cert.pem')
  const keyPath = path.resolve(__dirname, 'certs/dev-key.pem')
  if (!fs.existsSync(certPath) || !fs.existsSync(keyPath)) {
    throw new Error(
      'certs/dev-cert.pem and/or certs/dev-key.pem are missing -- run `npm run setup:https` first (one-time setup, see README.md).',
    )
  }
  return {
    cert: fs.readFileSync(certPath),
    key: fs.readFileSync(keyPath),
  }
}
