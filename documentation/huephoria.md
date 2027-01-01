# Huephoria

The whole idea of Huephoria is having an inversed Synthesiser - instead of converting electricity to sound, you can do the opposite here. Happy knobbing!

Huephoria captures live audio (this browser tab, or on Linux, a desktop audio source via `cava`) and drives an entertainment area's lights from it in real time -- a "rack" is one saved configuration of how that should look.
Multiple common rack types are already pre-configured. Most of them are audio-reactive, but also simple color faders are on the list of racks.

Several racks can run concurrently. It's best practice to not connect the same lights to multiple at the same time running racks (though some fancy effects can occur when done so).
What you see is what you get - the output meter and other preview visualizations show you, how your lights are driven.

A simple configuration could be to have 3 racks running. VU-Meter, Beat Pulse and a Strobe. Each of them has different lights connected:

![huephoria-racks-0.png](assets/huephoria-racks-0.png)

Each rack is delivering at least one bar on the output meter - some rack types split up to their configured bands.
Example given, VU-Meter would give you 3 pre-defined bands (bass, mid and treble):

![huephoria-racks-1.png](assets/huephoria-racks-1.png)

Modulators can be added on rack and/or band level as needed:

![huephoria-racks-2.png](assets/huephoria-racks-2.png)
![huephoria-racks-3.png](assets/huephoria-racks-3.png)

A non-audio-reactive rack type worthy to mention separately is the Transient Wave.
A signal generator creates waves, that move through your room/zone and drive your lights, as the wave passes the placed devices.
They can be configured extensively and allow thus a real 3d feeling on your lights setup:

![huephoria-waves-0.png](assets/huephoria-waves-0.png)
![huephoria-waves-1.png](assets/huephoria-waves-1.png)

Overview's room backgrounds can mirror whichever any of the shown visualizations and previews.
This can be configured in the settings:

![huephoria_overview-room-backgrounjd-0.png](assets/huephoria_overview-room-backgrounjd-0.png)
![huephoria_overview-room-backgrounjd-1.png](assets/huephoria_overview-room-backgrounjd-1.png)


### Playlist

A playlist allows you to let cycle through your list of racks. Let's say you have configured 4 different wave racks.

![huephoria-playlist-0.png](assets/huephoria-playlist-0.png)

You can then configure your playlist to cycle those 4 waves sequentially, switching every 4 beats. 

![huephoria-playlist-1.png](assets/huephoria-playlist-1.png)