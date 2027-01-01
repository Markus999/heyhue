"Rooms" and "Zones" are both just a named set of lights you control together -- the bridge treats them almost identically under the hood, but they're not quite interchangeable: a room can hold any device type (lights, plugs, sensors, ...) and a device can only ever belong to one room at a time, while a zone can only ever contain lights, and the same light can belong to several zones at once.

There's no real hierarchy between them either -- a zone built from two rooms' lights doesn't reference those rooms anywhere. Don't expect "zones nested inside rooms" to mean anything here.

"Add Group" asks which kind you want first, then lets you name it, pick its archetype (the room/zone "type" the official app uses to choose its own icon -- HeyHue itself doesn't use it for anything), and pick its member devices/lights.

Each room/zone row has its own power toggle (grouped_light, the one thing every member device shares) and a scene picker, if any scene already exists for it.
