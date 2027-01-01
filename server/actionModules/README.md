# Writing a new action module

An action module is a single object with this shape:

```js
export const myModule = {
  id: 'my-service',           // stored in an automation's action_json.moduleId
  label: 'My Service',         // shown in the action-type dropdown
  // Optional, but include both whenever the service needs any kind of account/bot/app to be
  // created first -- one line explaining what's needed, and a link to where to actually get it.
  // Rendered the same way above every module's own fields, so setting one up never feels like a
  // one-off, bespoke flow.
  setupHint: 'Create a thing on My Service’s own site to get an API key.',
  setupUrl: 'https://example.com/docs/getting-started',
  configSchema: [
    // `scope: 'service'` -- an account-level credential, configured once in Settings -> Services
    // and shared by every automation using this module, rather than re-typed into each one. Any
    // field without a `scope` (or `scope: 'automation'`) is this automation's own value instead,
    // edited right in the automation form (e.g. which channel/chat to post to).
    { key: 'apiKey', label: 'API key', type: 'secret', required: true, scope: 'service' },
    { key: 'channel', label: 'Channel', type: 'text', required: false },
  ],
  async send(config, context) {
    // config: the values the user filled in, keyed by configSchema's own `key`s.
    // context: { automationName, item, triggeredAt }
    const res = await fetch('https://example.com/api', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({ text: `${context.automationName} fired`, data: context.item }),
    })
    if (!res.ok) throw new Error(`My Service responded ${res.status}`)
  },
}
```

## Rules

- `configSchema` is declarative -- the frontend (`AutomationForm.tsx`/`SettingsView.tsx`)
  generates the form from it, so adding a field never needs a UI change. Each field: `key`, `label`,
  `type` (`'text'` | `'secret'` | `'url'` | `'select'` | `'boolean'`), optional `placeholder`,
  `options` (for `'select'`), `required`.
- `type: 'boolean'` renders as a checkbox -- works in either scope (e.g. telegram.js's own
  `inboundEnabled`, scope: 'service'). `required` has no real meaning for a checkbox (it's always
  either true or false, never "empty") -- don't set it on one.
- A free-text `message` field left empty should default to the raw triggering event as JSON
  (`JSON.stringify({ automation: context.automationName, event: context.item, triggeredAt:
  context.triggeredAt }, null, 2)` -- same shape the `webhook` action type's own fixed body uses),
  not a human-readable placeholder sentence -- see telegram.js/email.js/overlay.js. One field, one
  fallback, instead of a separate "forward the event instead" checkbox that could contradict
  whatever the user already typed into `message`.
  Skip this convention only when the field can't reasonably hold JSON at all (alexa.js's spoken
  `message` is `required: true` instead, for exactly this reason).
- `type: 'secret'` fields render masked (password input) client-side, and are the only ones ever
  treated as credentials -- don't read actual credentials from `process.env` or anywhere else
  outside what the user filled into a `configSchema` field.
- `setupHint`/`setupUrl` are optional but strongly encouraged for anything needing an external
  account/bot/app -- it's the difference between a module that explains itself and one that leaves
  the user guessing what to paste in. Skip them only for something genuinely self-explanatory.
- Prefer a bare `fetch()` call in `send()` over an official SDK whenever the service's own API is a
  plain REST/webhook call (true for most of these) -- keeps the module dependency-free and the
  whole feature opt-in by construction, not just by installation (see pagerduty.js/telegram.js).
  Reach for an actual npm package only when the integration genuinely needs one (a real protocol
  implementation, not just HTTP) -- and even then, keep it out of package.json's own dependencies
  the same way `newrelic`/`@newrelic/browser-agent` are (see the root README's "Optional: New Relic
  monitoring" section for that exact pattern), so installing HeyHue never pulls in a provider nobody
  asked for. In practice this carve-out has turned out to be a smaller category than it looks --
  email.js hand-rolls a minimal SMTP client over plain `node:net`/`node:tls` rather than reaching for
  `nodemailer`, since SMTP is itself just a plain, stable, 40-year-old line protocol, not meaningfully
  harder to speak directly than a REST API is. Reach for a real npm dependency only for a protocol
  that's genuinely NOT reasonable to hand-roll (binary framing, a complex handshake, etc.).
- `send()` must **throw** on failure, never return a status code -- the cooldown/test-route
  machinery in `automationEngine.js` expects exceptions to signal failure, same contract every other
  action type already follows.
- `send()` doesn't have to call out to an external service at all -- overlay.js's own action instead
  pushes to this app's own frontend (an SSE broadcast, see `server/overlayBroadcast.js`), for a
  notification that lives entirely inside HeyHue. Same module shape either way.
- Register the module in `index.js`'s `ACTION_MODULES` array. Nothing else needs to change.

See `pagerduty.js`/`telegram.js`/`email.js`/`overlay.js`/`alexa.js` for real, working examples.
