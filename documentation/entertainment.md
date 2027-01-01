An entertainment area is a set of lights the bridge streams real-time color/brightness updates to over a dedicated DTLS/UDP connection, instead of the normal slower REST API -- built for music sync and similar fast, continuous effects.

The bridge itself hard-caps every entertainment area at 10 lights. The setup wizard here enforces the same cap before you even try to save, instead of letting the bridge reject it afterward. Limit might be increased by us in a later version.

Only one real streaming session can run against a given set of lights at a time, bridge-wide -- the official apps show their own "already synced by another app" prompt for exactly this reason (e.g. an LG TV's own Hue Sync app vs. a HeyHue music-sync session on overlapping lights).

"Music sync" captures whatever audio is playing in any chosen browser tab, analyzes it into frequency bands, and drives each entertainment area's lights live from that. The session itself can't survive a page reload, so you have to pick another time te to be shared tab.

The streaming to a session can be switched on and off as needed.

This is how it should look like, when correctly configured and running:

![entertainment_area.png](assets/entertainment_area.png)