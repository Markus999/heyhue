# New Relic monitoring (optional)

Error/performance monitoring via New Relic, for both halves of the app -- genuinely optional,
including at the dependency level: neither agent package is listed in either `package.json`, so a
plain `npm install` never downloads them, and the app runs fine without doing anything below at
all.

- **Backend** (`server/newrelic.cjs`): `cd server && npm install newrelic --no-save`.
- **Frontend** (`src/lib/newrelic.ts`): `npm install @newrelic/browser-agent --no-save`.

Either one, once installed, is still off by default -- turn it on and paste its config in the
**Settings** tab's "Monitoring" section:

- Backend needs its real account **ingest license key** (Account settings → API keys in New
  Relic) and an app name.
- Frontend needs the whole config object New Relic's dashboard gives you when you create a
  Browser app (the one with top-level `info`/`init`/`loader_config` keys), pasted as-is.

A change only takes effect the next time it's actually (re)loaded -- the frontend on your next
page reload, the backend on its next restart -- neither agent can be enabled/disabled live while
already running.
