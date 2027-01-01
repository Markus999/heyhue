An automation is a trigger plus an action: When the trigger fires, then the action runs.

```"HeyHue" and "Hue" are two different kinds of automations here -- a regular Hue Automation (the kind the official app itself can create) only offers a rather narrow and fixed list of possibilities, basically only "based on schedule - set light state" and "based on geolocation - set light state". The first kind is supported, geolocation stuff yet to come. HeyHue's own automations are the richer kind above, saved to HeyHue only, never to the bridge.```

### Triggers (When...):

- EventStream -- reacts to anything that happens on the bridge (a button press, a sensor change, a light turning on, ...), optionally narrowed down to a specific resource type, resource id, and/or a field/operator/value condition. 
- Webhook -- HeyHue creates a dynamic URL for this automation; anything that sends a POST request to it fires the automation.
- Schedule -- fires at a fixed time, or relative to today's real sunrise/sunset, on whichever weekdays you pick, with an optional random jitter so it doesn't fire at the exact same second every day.
- A schedule-triggered automation can also have an end time -- allowing "Revert to previous state", eg switch off a smart plug, that got switched on via an automation.

### Actions (Then...):

- Hue -- sets a state on a Hue group, light, or smart plug.
- Webhook -- calls an external URL.
- Telegram / Email / Alexa / Overlay -- sends a message somewhere, if that integration is enabled in Settings.

### Custom actions

Besides the actions "Hue" (set a light state) and webhooks, additional actions live in ```server/actionModules``` including detailed instructions how own actions can be added easily by a simple pattern.

### Some examples to showcase what can be achieved:

Two different ways to control the smart plug, that your christmas light chain on your balcony is connected to (first is based on a schedule, second based on the light_level, that a motion sensors reports via the EventStream):

![automations-example-lightchain-0.png](assets/automations-example-lightchain-0.png)
![automations-example-lightchain-1.png](assets/automations-example-lightchain-1.png)

Setting a scene, as soon HeyHue receives request per webhook (the slug is used to create on this given example a dynamic endpoint (secured by basic auth), on https://localhost:8787/webhooks/alert):

![automations-example-webhook.png](assets/automations-example-webhook.png)

Send out an email, should the battery level of a particular sensor drop below 10%:

![automations-example-eventstream.png](assets/automations-example-eventstream.png)