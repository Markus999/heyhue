/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SERVER_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

declare const __NEWRELIC_BROWSER_AGENT_AVAILABLE__: boolean

declare module '@newrelic/browser-agent/loaders/browser-agent' {
  export const BrowserAgent: new (config: unknown) => unknown
}
