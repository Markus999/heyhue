# HeyHue

[![Docker build & publish](https://github.com/Markus999/heyhue/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/Markus999/heyhue/actions/workflows/docker-publish.yml)

A self-hosted dashboard for Philips Hue: your home as a floor plan, automations that react to anything
your bridge reports, and lights that follow your music.

![A floor plan in 3D, with every light at its real position](documentation/assets/overview-room_layout-5.png)

## Why it exists

The simple reason: the official app never made me happy.

I wanted to control all my devices without visiting various menus in various corners of an app. The
bigger the zoo gets, the more it benefits from one condensed, central place.

I wanted scenes that don't live only from a preview image and a promising name, but from the creativity
you put into them. Truly dynamic ones, with as many ways to configure them as possible, instead of a
12-step speed selector as the only choice.

I wanted real rooms with real dimensions, and devices at real positions in all three of them, in real
units. Not a room that is just a container with a name.

I wanted a tool that finally combines light and sound in endless ways, and makes it fun.

And I wanted to understand what's going on inside: easy insight into everything the bridge offers,
automations that can react to all of it, comfy features like lamp fixtures, professional monitoring, …

As the list of wishes grew, so did the realization: this can't be an add-on or an extension. It needs a
new app, with new approaches to things.

There was only one real premise: it has to be built on a state-of-the-art open-source stack, so that
anyone can easily tweak, modify or add anything. The only hard limits should be your imagination and the
hardware, not the tool.

## What it does

- **Overview:** draw your rooms to scale, put every light where it really is, and control them from
  there, in 2D or 3D.
- **Scenes:** describe a scene with rules such as "all decorative lights pink" instead of setting every
  lamp by hand. One scene works in any room.
- **Automations:** react to any event on the bridge, a webhook, a time, sunrise or sunset. Then switch
  lights, or send an email, a Telegram message or a PagerDuty alert.
- **Huephoria:** turn live audio into light with configurable racks such as VU meter, beat pulse,
  waves and strobe.
- **Devices:** everything the bridge knows about each lamp, sensor and switch, including firmware,
  battery levels and a guided reset.
- **EventStream and API Sandbox:** watch what the bridge reports live, and send your own requests.

![Huephoria with several racks](documentation/assets/huephoria-racks-0.png)

HeyHue talks to the bridge on your own network. For a bridge somewhere else there's an optional
[remote mode](documentation/setup/remote-mode.md) through Philips' cloud.

## Light-sensitivity warning

**Read this before using HeyHue's light effects.** Several features — Huephoria's audio-reactive
racks and its Strobe design especially, plus Entertainment streaming in general — can change your
lights' color and brightness very quickly, including genuine strobe speeds. That's deliberate: it's
the whole point of some of these effects, the same way a real strobe light at a concert or club is
deliberate. HeyHue doesn't impose a technical speed limit on them — using them responsibly is on
you, same as it would be with any other strobe light.

Rapid flashing light can trigger seizures in people with photosensitive epilepsy, and migraines,
dizziness or discomfort in others — including people with no history of either.

- If you, or anyone who can see the lights, has epilepsy or has ever had a seizure, talk to a
  doctor before using flashing or fast-changing effects.
- **Stop the effect immediately** if anyone feels dizzy, gets a headache, sees altered or blurred
  vision, has eye or muscle twitching, feels disoriented, or experiences any other discomfort.
- Don't run flashing effects where people who haven't seen this notice (guests, children) can see
  them.

The app itself shows this once on first run, and it's always available under Help → About.

## Getting started

You need a Hue Bridge and a Linux machine with Docker that's always on, such as a Raspberry Pi or a
mini PC.

```sh
docker run -d --name heyhue \
  --network host \
  --restart unless-stopped \
  -v heyhue-certs:/app/certs \
  -v heyhue-data:/app/server/data \
  ghcr.io/markus999/heyhue:latest
```

1. Open `https://<the machine's IP address>:8787`. Your browser warns about the certificate once,
   because HeyHue creates its own.
2. Pick your bridge from the list, or type in its IP address.
3. Press the round button on the bridge and click **Pair**.

More on this:

- [Docker in detail](docker/README.md): updates, what to back up, environment variables
- [Running from source](documentation/setup/from-source.md): development, HTTPS, systemd, code structure
- [Remote mode](documentation/setup/remote-mode.md)
- [New Relic monitoring](documentation/setup/new-relic.md)

Every part of the app is explained in its **Help** tab.

## Keep it on your own network

By default, anyone who can reach HeyHue can control your lights and use the services you've connected.
That's fine at home, but **don't expose it to the internet**.

Settings → Security can require a pairing link for every new browser. If you lock yourself out, run
`npm run reset-pairing` in `server/`, or with Docker
`docker exec -w /app/server heyhue npm run reset-pairing`.

## Problems and ideas

[Open an issue](https://github.com/Markus999/heyhue/issues/new/choose). This is a hobby project, so an
answer can take a while.

## Not a Signify product

HeyHue works with Philips Hue, but it's an independent, noncommercial hobby project — not made,
endorsed, sponsored or supported by Signify or Philips. It talks to your bridge through Signify's
Hue API, the same way any other third-party Hue app does. Its author alone is responsible for it:
bugs, support, and whatever it does to your lights. Please report HeyHue problems here, not to
Philips Hue support.

Philips is a registered trademark of Koninklijke Philips N.V.; Philips Hue, Hue and Signify are
trademarks of Signify Holding B.V. or its licensors. They're used here only to say which product
HeyHue works with.

## License

[PolyForm Noncommercial 1.0.0](LICENSE) — free to use, modify, and redistribute for any
noncommercial purpose (personal use, hobby projects, education, charities, public research,
government institutions, ...). Commercial use isn't covered by this license at all; reach out if
that's what you have in mind.
