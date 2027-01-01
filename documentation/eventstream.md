A live log of everything the bridge's own CLIP v2 eventstream reports -- every light/sensor/button/scene change, as it happens, independent of whichever view you have open elsewhere in this app.

Filter by resource type (the dropdown is pre-populated from types already seen in the log), or by a free-text search across type, id, and the raw event data itself -- handy for finding e.g. a specific sensor's readings, or confirming a button press actually reached the bridge.

This is also the easiest way to discover a device's real resource id, or to see exactly what a given event's payload looks like, when building an automation trigger that should react to it.

If you want for example to temperature one of your motion sensors reports:

![eventstream-temperature.png](assets/eventstream-temperature.png)