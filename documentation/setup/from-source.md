# Running HeyHue from source

For development, or if you don't want to use Docker. You need Node.js 22.12 or newer and
[mkcert](https://github.com/FiloSottile/mkcert).

```sh
git clone https://github.com/Markus999/heyhue.git
cd heyhue
npm install
npm run setup:https
npm run dev
```

In a second terminal:

```sh
cd server
npm install
npm start
```

Then open `https://localhost:5173`, or `https://<this machine's LAN IP>:5173` from another device on
the same network.

The backend in `server/` is required: a browser can't search the network for bridges, and every
bridge request goes through the backend's rate-limited queue. The bridge's own certificate is
self-signed, so the backend doesn't verify it.

## HTTPS certificate

Both the frontend dev server and `server/`'s backend need a locally-trusted
HTTPS certificate to run at all (see "Why HTTPS" below), via
[mkcert](https://github.com/FiloSottile/mkcert):

```sh
npm run setup:https
```

This installs a local Certificate Authority into your machine's trust store
(may ask for your password) and generates a certificate covering
`localhost` plus every LAN IP this machine currently has. Re-run it if you
move to a different network and HTTPS starts failing (the cert only covers
the LAN IP(s) it saw at generation time).

**To also use HeyHue from a phone or other device on the same network**
(e.g. to use its camera for scanning a device's QR code — genuinely nicer
than a laptop webcam for this), that device needs to trust the same CA too,
or it'll hit its own untrusted-certificate warning. The setup script prints
the CA's public certificate path at the end — get that file onto the other
device (AirDrop, email, a quick temporary local file server) and install it
as a trusted root certificate; steps differ by OS (Android: Settings >
Security > Encryption > Install a certificate > CA certificate. iOS:
install the profile, then separately enable full trust for it under
Settings > General > About > Certificate Trust Settings).

**Why HTTPS, not just plain HTTP:** a phone's camera access (`getUserMedia`,
needed for QR scanning) is blocked outright by browsers on any page that
isn't a "secure context" — HTTPS, or `localhost` specifically exempted, but
not a plain-HTTP LAN address. Self-signed HTTPS (`openssl` or similar) was
deliberately not used instead: browser certificate-trust exceptions don't
carry across different origins (the dev server on one port, the backend on
another), so that would mean clicking through *multiple* separate
untrusted-certificate warnings instead of mkcert's one-time, zero-warnings
setup.

## Running permanently with systemd

For day-to-day dev use on a Linux desktop/laptop -- not the Docker/Pi self-host case above --
neither half needs to be started by hand each session at all. Two systemd **user** services (one
per process, standard systemd practice -- see below for why not one combined unit) keep both
running across logins and reboots, restarting themselves automatically if either ever crashes, so
Local mode's discovery, every background automation (schedules, eventstream-triggered rules, the
schedule-end-time snapshot/revert/fade-off), AND the dashboard itself just keep working whenever
the machine is on -- whether or not a terminal or editor happens to be open.

**Backend** -- create `~/.config/systemd/user/heyhue-server.service`:

```ini
[Unit]
Description=HeyHue backend (bridge discovery, automations, remote-mode proxy)
After=default.target
StartLimitIntervalSec=300
StartLimitBurst=20

[Service]
WorkingDirectory=/path/to/heyhue/server
ExecStart=/usr/bin/node index.js
Restart=always
RestartSec=2

[Install]
WantedBy=default.target
```

(Swap in New Relic's own bootstrap flags on `ExecStart` -- see [New Relic monitoring](new-relic.md) -- if that's enabled; a plain `node index.js` is the minimal version without it.)

**Frontend** -- create `~/.config/systemd/user/heyhue-frontend.service`:

```ini
[Unit]
Description=HeyHue frontend (Vite dev server)
After=default.target
StartLimitIntervalSec=300
StartLimitBurst=20

[Service]
WorkingDirectory=/path/to/heyhue
ExecStart=/path/to/heyhue/node_modules/.bin/vite
Restart=always
RestartSec=2

[Install]
WantedBy=default.target
```

(Invokes the local `vite` binary directly rather than `npm run dev` -- skips an unnecessary npm
wrapper process; it has its own `#!/usr/bin/env node` shebang, no `node` prefix needed.)

**Why two separate units, not one:** they're genuinely different processes with different restart
needs. The backend holds the eventstream connection and runs automations -- things that matter
even with no browser open at all -- so a frontend-only restart (e.g. after a `vite.config.ts`
change) must never take it down, and vice versa. A single combined unit would need a wrapper
script babysitting two child processes under one systemd-tracked PID, losing that independent
restart/crash-isolation for no real benefit. (If you want one command that restarts both at once
without losing that independence, a systemd `.target` unit grouping them is the clean way -- not
set up here since it wasn't needed, but straightforward to add.)

Then enable and start both:

```sh
systemctl --user daemon-reload
systemctl --user enable --now heyhue-server.service heyhue-frontend.service
```

After any change under `server/`, restart the backend with `systemctl --user restart
heyhue-server.service`. After a change that needs a hard frontend reload (most `src/*` edits don't
-- Vite's own HMR already picks those up live), restart the frontend with `systemctl --user
restart heyhue-frontend.service`. `systemctl --user status <unit>` shows whether either is
actually up. `loginctl enable-linger $USER` additionally keeps user services running even with no
session logged in at all (needed if the machine should keep automations firing overnight/while
away, not just across a desktop login).

## Structure

- `src/api/` — clients for the backend's routes.
- `src/lib/bridgeSource.ts` — the `BridgeSource` union (`local` or `remote`) and the calls that
  change something on a bridge, so the UI doesn't care which mode is active.
- `src/hooks/`, `src/components/` — React state and views.
- `src/lib/` — logic without UI: scenes, audio analysis, geometry, local preferences.
- `server/index.js` — every HTTP route of the backend.
- `server/discovery.js` — bridge discovery and the per-bridge request queue.
- `server/automationEngine.js`, `server/actionModules/` — automations and what they can trigger.
- `server/entertainment.js` — entertainment streaming over DTLS.
- `server/db.js` — SQLite storage.
- `documentation/` — the pages shown in the app's Help tab.

## Pre-commit hook

A plain git hook, no husky/lint-staged -- `.githooks/pre-commit` runs `tsc -b` and `oxlint`,
blocking the commit on a real type error or an ERROR-level oxlint rule. Size/complexity rules
(`max-lines`, `max-lines-per-function`, `complexity`, `max-depth`, `react/jsx-max-depth`) are
WARN-level on purpose -- they print but never block, since plenty of existing files already exceed
them. Enable once per clone:

```sh
git config core.hooksPath .githooks
```

## Scripts

Frontend:

- `npm run dev` — dev server with HMR
- `npm run build` — type-check (`tsc -b`) and production build
- `npm run lint` — oxlint
- `npm run preview` — preview the production build locally

Backend (`server/`):

- `npm start` — run once
- `npm run dev` — run with auto-restart on file changes
