A raw request builder/tester against the bridge's own API, and against HeyHue's own backend routes -- no abstraction in between, so you see exactly what's sent and exactly what comes back.

V1 and V2 both talk to the paired Hue bridge directly (through the backend's own proxy, same as every other request this app makes) -- pick a resource, pick a method, edit the request body, send it. Useful for poking at a resource this app doesn't have a dedicated screen for yet, or for confirming exactly what the bridge returns before building a feature around it.

HeyHue is the same idea applied to this app's own backend instead: rooms, floors, device positions, rules, settings, entertainment session control, and everything else `server/` exposes that isn't a bridge passthrough.

A "Submit and dump" button is also available -- it writes the current request/response to a local file, that occasionally can be helpful while debugging.

Most views offer a "source" link - clicking it will bring you to this sandbox, pre-configure the needed request settings for this particular object - and all you need to do is to hit the submit button:

![api_sandbox.png](assets/api_sandbox.png)