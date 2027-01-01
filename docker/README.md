# Running HeyHue as a packaged container

A single `Dockerfile` at the repo root builds the frontend (a production Vite build) and the
backend together into one lean image -- one container, one process, one port.

## Build and run

```sh
docker build -t heyhue .

docker run -d --name heyhue \
  --network host \
  -v heyhue-certs:/app/certs \
  -v heyhue-data:/app/server/data \
  heyhue
```

Then open `https://<the device's own LAN IP>:8787` from any device on the same network (phone,
tablet, laptop) -- you'll see one "this certificate isn't trusted" warning the first time each new
device visits, the same click-through this app already asks for the first time it reaches a Hue
bridge's own self-signed cert. That's expected, not a bug -- see "Certificates" below for why.

**`--network host` is required.** Bridge discovery uses SSDP, which is UDP multicast, and Docker's
default bridge networking never passes that through. The generated certificate also needs the
device's real LAN IP, which a container only sees with host networking.

## Verifying a build locally before trusting it

Before relying on any build of this image (your own local one, or one about to be pushed to the
registry below), it's worth actually booting it and confirming it serves a real response -- not
just that `docker build` exited 0. The image's build
runs a strict production CSS minifier that `tsc -b`, `oxlint` and the dev server don't, so it can
catch problems they miss.

```sh
docker build -t heyhue-local-test .

# A throwaway port mapping, not --network host, so a quick local test never collides with a real
# heyhue-server already running on this same machine (e.g. via the systemd services this project's
# own dev setup uses) -- SSDP discovery and the cert's real-LAN-IP SAN don't matter for this check.
docker run -d --name heyhue-smoke -p 18787:8787 heyhue-local-test

# Retry for a few seconds -- cert generation + server startup both take a moment.
for i in $(seq 1 15); do
  curl -ksf https://localhost:18787/ >/dev/null && echo "Responded after ${i}s" && break
  sleep 1
done
curl -ks https://localhost:18787/ | head -8   # should be the real index.html, not an error page

docker logs heyhue-smoke       # check for anything unexpected, e.g. an uncaught exception
docker rm -f heyhue-smoke
docker rmi heyhue-local-test   # the throwaway test image, not anything actually in use
```

## Continuous publishing (GitHub Actions)

`.github/workflows/docker-publish.yml` automates exactly the build (and a variant of the smoke
test above) on every push to `main`, plus a pushed `v*.*.*` git tag for a deliberate release
checkpoint:

1. **Verify** -- the same `tsc -b` + `oxlint src server` this project always runs before trusting a
   change, as a gate before anything gets built at all.
2. **Build + push** -- a multi-arch image (`linux/amd64` + `linux/arm64`, via Docker Buildx/QEMU --
   a Raspberry Pi is arm64, GitHub's own runners are x86) pushed to GitHub Container Registry at
   `ghcr.io/markus999/heyhue`. Tagged `:latest` (only on a `main` push, never a tag build -- a
   tagged release is a deliberate checkpoint, it shouldn't silently also redefine what `:latest`
   means for anyone already pulling it), the commit's short SHA (`:sha-xxxxxxx`, a stable reference
   regardless of what `:latest` currently points to), and -- only when triggered by a pushed
   `v*.*.*` git tag -- that exact tag too, e.g. `:v0.1.0`.
3. **Smoke test** -- pulls the image it just pushed and boots it for real (same recipe as "Verifying
   a build locally" above, automated) before anything downstream would trust `:latest`.

No manual registry login/secrets setup needed -- it authenticates with the repository's own
automatic `GITHUB_TOKEN`, scoped by the workflow's own `permissions: packages: write`.

**Package visibility** is private on first publish and independent of the repository's own
visibility. Making the package public is a separate setting on the package itself.

Once this has run at least once, pulling a published image is the same as building it locally,
minus the build step:

```sh
docker pull ghcr.io/markus999/heyhue:latest
# then the same `docker run` invocation as "Build and run" above, just with this image instead
```

## What to persist

Two volumes, both needed for a container recreation (not just a restart) to keep working the way
a plain `npm start` on a normal machine already does:

- `/app/certs` -- the generated self-signed certificate + key (see below). Losing this just means
  every device re-does the one-time click-through warning; nothing worse.
- `/app/server/data` -- the SQLite database (every paired bridge, every automation, room layout,
  Settings -> Services credentials, ...), the error log, AND `.encryption.key` (generated on first
  start) -- the AES-256-GCM key every stored credential (Settings -> Services, the NR license key)
  is encrypted with. Losing the DB alone means starting over from an empty install; losing just the
  key while keeping the DB is worse -- every credential already saved becomes permanently
  undecryptable garbage, not recoverable by re-pairing or restoring anything. Both live in this one
  volume together on purpose, so a backup of it is a backup of both at once.

  **Don't mount `/app/server` itself.** A named volume is only filled from the image on its first
  use, so every later image update would be hidden behind the old code.

## Certificates

`scripts/docker-generate-cert.mjs` runs once at container start (idempotent -- a no-op once a cert
already exists, so a restart doesn't invalidate devices that already clicked through the warning).
It generates a **plain self-signed** certificate via `openssl`, deliberately NOT the `mkcert`-based
one the normal dev setup (`npm run setup:https`) uses -- mkcert's whole value is a locally-trusted
CA installed into one specific machine's OS/browser trust store, which doesn't translate into a
container running on a Raspberry Pi somewhere. The trade-off: every new client device sees one
real browser warning instead of mkcert's zero-warning experience on a single dev machine. Simpler
to run, slightly less polished to look at the first time.

## Optional environment variables

Everything below is genuinely optional -- Local mode (the everyday way to use HeyHue) needs none
of it. Pass with `docker run -e KEY=value` or `--env-file`:

- `HUE_REMOTE_CLIENT_ID` / `HUE_REMOTE_CLIENT_SECRET` / `HUE_REMOTE_REDIRECT_URI` -- only for
  Remote mode (a bridge that isn't locally reachable). See [Remote mode](../documentation/setup/remote-mode.md).
- `NEW_RELIC_LICENSE_KEY` / `NEW_RELIC_APP_NAME` -- only with an image that includes the
  agents: `ghcr.io/markus999/heyhue:latest-newrelic`, or your own build with
  `--build-arg WITH_NEW_RELIC=1`. The standard image contains neither agent. Monitoring still has to be enabled in
  Settings; see [New Relic monitoring](../documentation/setup/new-relic.md).
- `PORT` -- defaults to `8787`.

## Known trade-offs -- for a later, less-trusted deployment

These don't matter much on a single trusted household network, but they do as soon as HeyHue is
reachable from anywhere else:

- **No authentication on the backend's own API by default.** Unless you enable the pairing link in
  Settings → Security, anything that can reach the container's
  port can read/control every paired bridge, every automation, and every Settings -> Services
  credential (bot tokens, SMTP password, PagerDuty key, ...) -- fine on a LAN only the household is
  on, a real problem the moment this is port-forwarded to the open internet or shared with a
  less-trusted network.
- **CORS reflects any Origin, same as the existing dev setup.** Deliberately permissive today (so a
  phone on the same network just works, no origin allowlist to maintain) -- combined with "no
  auth" above, this is the same trust model as the dev setup, not a new, container-specific
  weakening.
- **Stored credentials are encrypted at rest** (AES-256-GCM, see `server/secretCrypto.js`). That
  protects the SQLite file on its own, such as a leaked backup without its key. It doesn't protect
  against anyone who can reach the backend's API (see above).
- **`--network host` gives the container access to the host's whole network stack**, which is
  broader than typical container isolation.
- The generated certificate's Subject Alternative Names can pick up incidental interfaces (e.g.
  Docker's own internal bridge IP showed up alongside the real LAN IP in testing) -- harmless, just
  a little untidy; worth filtering to the genuinely-LAN-facing interface(s) only, later.
