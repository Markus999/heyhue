import './lib/newrelic'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { PairingGate } from './components/PairingGate.tsx'
import { installPairingAuthFetch } from './lib/pairingAuth'

installPairingAuthFetch()

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <PairingGate>
      <App />
    </PairingGate>
  </ErrorBoundary>,
)
