# Remote mode (Hue Cloud)

For a bridge you can't reach directly, for example while you're away from home. Requests go through
Philips' cloud (`api.meethue.com`) instead of your own network. Live updates aren't available in this
mode, because the cloud API doesn't offer them.

## Setup

1. Register an app at the [Philips Hue Developer Portal](https://developers.meethue.com) to get a
   `client_id` and a `client_secret` for the Remote API. Signify may have to approve the app first.
2. Set the app's callback URL to `https://localhost:8787/auth/hue/callback`.
3. Give the backend these settings, in `server/.env` (copy `server/.env.example`) or as environment
   variables of the container:
   - `HUE_REMOTE_CLIENT_ID`
   - `HUE_REMOTE_CLIENT_SECRET`
   - `HUE_REMOTE_REDIRECT_URI`: exactly the callback URL you registered
4. Restart the backend.
5. In HeyHue, open the bridge connection, switch to **Remote** and click **Connect via Hue Cloud**.
   You log in at Philips, allow access, and come back connected.

## If you registered a different callback address

The address only matters for that one redirect, and the redirect happens in your browser. If it leads
to a page that doesn't exist, replace the host in the address bar with the address of your HeyHue
backend, such as `https://localhost:8787`, keep everything from `/auth/hue/callback?code=` onwards, and
press Enter. The code expires quickly.

## Why this needs the backend

The login needs the `client_secret`, which must not end up in a browser. The backend keeps it, stores
the resulting tokens, and renews them by itself.
