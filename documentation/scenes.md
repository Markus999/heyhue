HeyHue's scenes follow a different concept than original scenes. 
In essence, they are just container for selectors for devices and the actions connected to those - those condition-action-statements we call a rule.
A scene can have many rules. That selectors provide a dynamic device discovery. As a scene only exists once, but as several rooms might need different variants of that scene, we added a "manual override" per room. 

The selectors should provide a broad way to select to the right devices for your scene. The most basic one would be __all__, which - by surprise - would apply defined action for all found lights - of course only, if the defined action is applicable. 

![All lights, flat warm color](assets/scenes-rule-all-lights-warm-white.png)

Adding this rule simply mean then, that in a room where this scene gets applied to, will have all lights in this room set to a warm white.
In another example, only the as decorative marked lights would get set to pink.

![Function: decorative, flat pink color](assets/scenes-rule-decorative-pink.png)

### Available selectors (for some selectors, the possible values depend on your setup): 

- All
- Resource type (eg. light, contac, ...)
- Archetype (eg. sultan_bulb, hue_lightstrip, ...)
- Capability (eg. color, gradient, ...)
- Position (x,y, and z, values to be defined with the help of a list of comparison operators)
- Function (functional, decorative, mixed)
- Every Nth light(eg. 2, in order to split your rooms devices evenly)
- On/off (eg. only grep devices by defined state "Off")
- Name contains (eg. "candle", to only select candle lights)
- Random subset (eg. 50% would give you random 50% of the devices of a room)
- Remaining (all lights not matched by an earlier rule)
- Rotator (dynamic selector, a sweeping "clock hand")

### Available actions:

- None
- Flat Color
- Gradient (by position)
- Palette (round-robin)
- Sparkle (Random per light)
- Color Loop
- Gradient Loop

The whole mechanism allows basically to create a scene, without needing to hardwire it upfront to any to be used devices or rooms.
Less of fixed template, but rather a dynamic blueprint. 

As this might sound too abstract, let's create a scene called "Austria" (supposed to let your room shine in the colors of the Austrian flag):

![scenes-example-austria.png](assets/scenes-example-austria.png)

A simple way of doing this would be to have 2 rules. FIrst rule would set a flat red color to all lights in the lower as well as in upper third of your rooms height (using the position selector requires proper x/y/z placement of your lights, done on the overview). 
A second rule then just set all remaining lights - so those "in the middle" to a flat white. 
Of course this example would only make sense if applied to a room then, that has lights really placed to display such configuration - not being a strict requirement though. 