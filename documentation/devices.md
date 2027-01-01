Every device paired to the bridge, grouped by category (lights, plugs, sensors, switches, ...) - everything at glance. Click a device to see its own "General" tab -- its raw CLIP v2 data, including fields the official app doesn't surface at all.

From here you can assign a device to a room, rename it, and configure the things specific to its type: a light's power-on behavior, a motion sensor's Daylight settings, a switch's button/rotary targets, and so on.

![devices-list.png](assets/devices-list.png)

"Reset" does both steps a factory reset needs together: it unpairs the device from the bridge entirely, then shows the model-specific physical reset instructions right after, looked up from its model id automatically. Use the "All reset methods" tab in Help instead if you want to look up a model's reset procedure ahead of time, or for a device that acts stubborn on that part.

An "Update"-button becomes available if a firmware update is possible. Clicking it does not directly result in an update - the device just gets flagged as to be updated, as the bridge decides when this will happen. 

Devices will keep a history record on firmware changes. Also, a modal overlay will make aware any updates that happened.

![devices-version_history.png](assets/devices-version_history.png)