export const HELP_TEXT: Record<string, string> = {
  'heyhue-scene-test-add-modifier':
    'Modifiers can be used to set additional dependencies on rules, that are unrelated to any selection etc. ' +
    'Being able to let a scene behave totally different during a certain time range, or on another ' +
    'example - increase the brightness of a scene, should your sensor report the light_level is falling below ' +
    'a certain value - adds another layer of flexibility to scenes.',
  'edit-heyhue-scene-streaming-mode':
    'Automatic: tries the Entertainment (streaming) API first and quietly falls back to the regular ' +
    "REST API, light by light, if a streaming session can't be opened.\n\n" +
    'Always stream: waits for a real streaming session before doing anything, and errors instead of ' +
    "silently falling back if one can't be opened.\n\n" +
    'Direct control only: never creates or uses an entertainment area at all: no auto-created area, ' +
    'no streaming attempt, ever.',
  'heyhue-scene-test-selector-type':
    'The job of a selector is to dynamically discover lights and other devices in a room#.\n' +
    'Choose from a list of selectors:\n\n' +
    '"All" - you guessed it already - will select all lights a room can offer.\n' +
    'Other selectors allow a way more fine-grained search, eg. the selector "Function" makes it possible\n' +
    'to select lights based on their configured function, for example "decorative" lights. Another rule\n' +
    'could be dedicated to do something with available gradients - using the selector "Capability" with the\n' +
    'option "gradient" takes care of that. Want to have the lights on the lower half of your room shine red and\n' +
    'on the upper half in green? Creating 2 rules, both using the selector "Position" for the z-axis makes that\n' +
    'easily possible. Selectors of course don\'t expect to find a matching light - so if you for example don\'t\n' +
    'have any decorative lights, the particular rule\'s condition just can\'t be met and hence the rule won\'t\n' +
    'be applied.',
  'edit-heyhue-scene-brightness':
    'Scene brightness - it scales every rule\'s own resolved brightness, it doesn\'t replace it!',
  'band-source':
    'Which part of the sound this band listens to.\n\nFull spectrum: everything.\nHarmonic: only long tones such as pads, vocals or bass lines.\nPercussive: only short hits such as kicks, snares or plucks.',
  'design:brightness':
    "The main dimmer of this rack. It limits how bright the lights get, but doesn't change how strongly they react.\n\nGradient racks can't use it: the bridge only accepts colors for a gradient, no brightness.",
  'design:sensitivity':
    'How strongly the whole rack reacts to the sound. It multiplies the level of every band.\n\nTurn it up if the lights barely move, down if they are at full brightness all the time.',
  'design:softness':
    'Makes all bands of this rack calmer. It pulls the Attack and Release of every band towards 0.8 seconds.\n\n0% leaves each band as it is set.',
  'design:sharpness':
    'Pushes the lights towards fully on or fully off, with less in between. It comes on top of the Sharpness of each band.',
  'gradient:style':
    'How the light spreads the colors along its length.\n\nLinear: three colors blending into each other.\nMirrored: three colors, mirrored along the light.\nDiffuse: two to five colors blending softly.\nSegmented: two to five colors with hard edges.\nRandom: two to five colors, scattered.',
  'gradient:orientation':
    'The order of the colors along the light. Reversed starts at the other end, handy if a strip is mounted the other way round.\n\nGreyed out when it makes no difference, or while a modulator is switching it.',
  'gradient:rotation':
    'Lets the colors wander along the light, one place at a time.\n\nOff: every color stays in its place.\nTimer: a step at a fixed interval, set with Every.\nBeat sync: a step on the beat, set with Sync to beat.',
  'gradient:direction':
    'Which way Rotation moves the colors. Needs Rotation to be on.',
  'gradient:every':
    'The time between two steps when Rotation is set to Timer.\n\nThe bridge gets about five color changes per second, so very short times skip steps.',
  'gradient:source':
    'Where the colors come from.\n\nFixed: they stay as set on the color wheel.\nDrivers: each color gets its own driver box and can stay, fade over time or follow the music.',
  'gradient:driver':
    'What moves this color.\n\nFixed: nothing, it stays as set on the color wheel.\nTime: it fades to a second color and back, again and again.\nMusic: the louder its frequency band, the closer it gets to the second color. The band appears below.',
  'gradient:fade-duration':
    'How long one fade to the second color takes. Used by the Time driver.\n\nWith Multicolor it is the time for one round through all colors.',
  'gradient:fade-end':
    'What happens when the fade has reached the second color.\n\nBack: it fades back the same way.\nRestart: it jumps to the first color and starts again.\n\nMulticolor always runs in a loop.',
  'beat:sync':
    'Follows the detected tempo instead of a fixed time.\n\n1/1 acts on every beat, 1/2 on every second, 1/4 on every fourth and 1/8 on every eighth. So 1/8 is the slowest.',
  'beat:min-confidence':
    'How sure the tempo detection has to be before beats count. The current value is shown in the Beat box.\n\nHigher ignores doubtful beats in quiet or irregular parts. 0% accepts any detected tempo.',
  'modulator:rate':
    'How often the curve repeats per second. 0.25 Hz means one round every four seconds.\n\nNot used while the modulator follows the beat.',
  'modulator:offset-x':
    'Shifts the curve in time, as a share of one round.\n\nTwo modulators with the same Rate and different offsets take turns instead of moving together.',
  'modulator:depth':
    'How far the curve swings, so how strongly it moves its target. At 0% the modulator does nothing unless Offset Y is set.',
  'modulator:offset-y':
    'Moves the whole curve up or down. Use it to push a value mostly in one direction.\n\nWhatever leaves the box in the preview is cut off at its edge.',
  'modulator:width':
    'How much of each round stays on. Low gives short flashes, high gives short gaps.',
  'modulator:applies-as':
    'How the curve is combined with the value you set on the knob.\n\nScale current value: makes it larger and smaller in proportion.\nSwing (wraps around): moves it back and forth around the set value. Past the end it continues from the start, as an angle does.',
  'band:sensitivity':
    'How strongly this band reacts. It multiplies only the level of this band.\n\nHighs usually carry less energy than bass, so they often need more.',
  'band:softness':
    'A shortcut for Attack and Release: turning it sets both at once, from quick to slow.',
  'band:sharpness':
    'Pushes the level of this band towards fully on or fully off, so changes look harder.',
  'band:autoRangeSeconds':
    'Adapts to the music: the quietest and loudest levels of the last moments become 0% and 100%.\n\nGood for quiet songs or bands that never get loud. Longer times react more calmly. 0 turns it off.',
  'band:onsetPeak':
    'The level this band jumps to on a beat.',
  'band:onsetFloor':
    'The level this band falls back to between beats. Above 0% the lights never go fully dark.',
  'band:onsetThreshold':
    'How far the sound has to rise above its recent average to count as a beat.\n\nLower finds more beats, including weak ones. Higher reacts only to clear hits.',
  'band:attack':
    'How long the band takes to rise when the sound gets louder. 0 ms follows at once, higher values fade in.\n\nHas no effect with Tween out or No tween.',
  'band:release':
    'How long the band takes to fall when the sound gets quieter. Longer values leave a glow after each hit.\n\nHas no effect with Tween in or No tween.',
  'band:tween':
    'Which changes are smoothed.\n\nTween in: only the rise, using Attack.\nTween out: only the fall, using Release.\nTween in & out: both.\nNo tween: neither, the lights jump.',
  'band:trigger':
    'How the band turns sound into movement.\n\nContinuous: follows the loudness all the time.\nOn beat: jumps to Peak on each detected hit and falls back to Floor.',
  'fade:startBrightness':
    'Brightness of the start color. The same color on both ends with 0% here fades it in from black.',
  'fade:endBrightness':
    'Brightness of the end color. At 0% the light fades out.',
  'fade:durationMs':
    'How long one fade takes. With Reverse on, the way back takes just as long.\n\nWith Multicolor it is the time for one round through all colors.',
  'strobe:frequencyHz':
    'Flashes per second while a burst is running.\n\nFast flashing can trigger seizures in people with photosensitive epilepsy. Please be careful with guests.',
  'strobe:burstMs':
    'How long the lights flash before the pause starts.',
  'strobe:cooldownMs':
    'How long the lights stay off between two bursts. Keep it clearly longer than the burst.',
  'wave:source':
    'What travels through the room.\n\nPulse: a steady wave with its own Shape and Rate.\nBand: the live level of a frequency band, which you set up below.',
  'wave:waveForm':
    'Linear: a straight front moving in the direction of Angle.\nRadial: a ring spreading from a point you click in the preview.',
  'wave:shape':
    'The curve a Pulse wave sends through the room, from soft rolling to hard on and off.',
  'wave:invert':
    'On: the lights are bright at rest and get dark as the wave passes.',
  'wave:rateHz':
    'How often a new pulse starts per second. How fast it then travels is set with Speed.',
  'wave:angleDeg':
    'The direction a Linear wave travels in. 180° more turns it around.',
  'wave:speed':
    'How fast the wave travels. At 1× it takes about two seconds straight across the room.\n\nLower speeds make the delay between lights easier to see.',
  'wave:dutyCycle':
    'How much of each wave is lit. Lower gives a narrow front with a wide dark gap behind it.',
  'wave:decay':
    'How much the wave fades on its way through the room. At 0% it arrives as strong as it started.',
  'wave:depth':
    'How far the brightness swings. At 0% the lights stay at a steady middle level, at 100% they use the full range.',
  'wave:gridSteps':
    'How many cells the room is divided into along each side. Lights in the same cell act together.\n\nHigher looks smoother but takes more computing power, lower moves in visible steps.',
  'wave:smoothing':
    'How long changes of Angle, Speed, Depth, Wave width, Echo decay or the origin take to glide to their new value.\n\nIt also softens modulators on those knobs. Rate and Resolution always change at once.',
  'room-background-mode':
    "Default is today's soft room-color wash, from whatever's actually lit (works regardless of Light " +
    'DJ). The other 6 mirror Huephoria\'s own live visualizations straight onto every room with a real ' +
    'light, so they only show anything while a design is actually capturing/streaming: ' +
    'Spectrum: the raw frequency bars. ' +
    "Terrain: each light rendered as a colored peak at its own placed position. " +
    'Output meter: each active band as a bar, in its own resolved color. ' +
    "Lights: those same per-band colors again, tiled instead to fill the whole room as a mosaic " +
    "of flat color swatches (not position-based: an uneven count just leaves a gap, no problem). " +
    "Placement: a flat colored swatch at each light's own position, no blending: handy for " +
    'checking a placed position is actually right. ' +
    "Wave: a Wave-enabled design's traveling front swept across the floor, with each light's own " +
    'position ringed so you can watch it actually reach them. ' +
    'Falls back to Default automatically whenever the picked one has nothing live to show.',
  'add-automation-trigger-type':
    'Trigger defines what your automation should react on, may be an event or time based:\n' +
    'EventStream: any event that got propagated to the EventStream can be listened to.\n' +
    'Webhook: you can create on HeyHue dynamic endpoints, that trigger on receiving a request your automation.\n' +
    'Schedule: if your automation should be time-based, this is your trigger.\n' +
    'EventStream, gated by a bridge Automation: TODO',
  'add-automation-resource-type':
    'Define here the resource type, if you want your automation only getting triggered by EventStream messages of a certain resource type. ' +
    'A list of already known resource types gets pulled from the EventSTream logs and prepopulates the option list.',
  'add-automation-resource-id':
    'Define here the resource id, if you want your automation only getting triggered by EventStream messages coming from a certain resource id.',
  'add-automation-field':
    'Define here, on which field on the EventStream message you want to base your condition to be met on.',
  'add-automation-operator':
    'Define here the operator to be used in your conditional statement.',
  'add-automation-value':
    'Define here the to be compared value for your conditional statement.',
  'add-automation-action-type':
    'Choose here which action should happen, in case the condition was met:\n\n' +
    'Webhook: Calls a webhook.\n' +
    'Hue: Sets a state for an Hue group, light or smart plug.\n' +
    'Telegram*: Sends a message to a Telegram bot.\n' +
    'Email*: Sends a message to an Email address.\n' +
    'Alexa*: Sends a message to Alexa.\n' +
    'Overlay*: Lets a message appear within a modal overlay on HeyHue.\n\n' +
    '* only available, if the action is enabled in the settings',
  'add-automation-webhook-url':
    'On defined URL, a POST requests will be done, the body contains { automation, event, triggeredAt } as JSON.',
  'add-automation-state-target-mode':
    'Define here, if the target should be a group/light or a smart plug.',
  'add-automation-state-plug-id':
    'Define here the smart plug, that should change its power state.',
  'add-automation-state-power':
    'Define here, which power state should be set.',
  'add-automation-module-telegram-chatId':
    'Define here, which Chat ID should be used.',
  'add-automation-module-telegram-message':
    'Define here, which message should be sent.',
  'add-automation-module-email-toAddress':
    'Define here to which address the Email should be sent.',
  'add-automation-module-email-subject':
    'Define here, which subject should be used for the Email.',
  'add-automation-module-email-message':
    'Define here, which message should be sent.',
  'add-automation-module-overlay-message':
    'Define here, which message should appear in a modal overlay.',
  'add-automation-module-alexa-device':
    'Define here the Alexa speaker ID.',
  'add-automation-module-alexa-message':
    'Define here, which message will be sent.',
  'add-automation-webhook-slug':
    'Define here the endpoint slug. Becomes part of the URL an external service POSTs to.\n' +
    'A Basic Auth credential is generated once this automation is created - see its own row below for a ready-to-copy example request.\n',
  'add-automation-schedule-time-mode':
    'Choose from a list of trigger types:\n\n' +
    'At a fixed time' +
    'Sunrise' +
    'Sunset',
  'add-automation-schedule-days':
    'Define here, on which weekdays this automation should trigger. At least one day is required -- ' +
    "selecting all 7 just fires every day, same as picking each one individually: there's no separate " +
    '"no restriction" state.',
  'add-automation-jitter':
    'Define here a random offset (in minutes) applied to the trigger time, so it fires a few minutes ' +
    'earlier or later each time instead of at the exact same second every day.',
  'add-automation-schedule-end-time-mode':
    'Define here when the end action (the checkbox above) should fire: at a fixed time, or relative to ' +
    "today's real sunrise/sunset.",
  'add-automation-schedule-end-behavior':
    'Define here what happens at the end time: revert every light this automation touched back to ' +
    'whatever it was doing right before the start action fired, or fade it to off over a set duration.',
  'heyhue-scene-test-archetype':
    'Define here, by which archetype you want to select devices.',
  'heyhue-scene-test-capability':
    'Define here, by which capability you want to select devices.',
  'heyhue-scene-test-function':
    'Define here, by which function you want to select devices.',
  'heyhue-scene-test-nth-every':
    'Define here the real value for nth.',
  'heyhue-scene-test-nth-offset':
    'Define here, which offset should be used.',
  'heyhue-scene-test-on':
    'Define here, by which device power state you want to select devices.',
  'heyhue-scene-test-name':
    'Define here, which string device names need to contain to be selected.',
  'heyhue-scene-test-distance-x':
    'Define here, by which relative x position you want to select devices.',
  'heyhue-scene-test-distance-y':
    'Define here, by which relative y position you want to select devices.',
  'heyhue-scene-test-distance-z':
    'TODO',
  'heyhue-scene-test-distance-within':
    'Define here the maximum radius.',
  'heyhue-scene-test-random-fraction':
    'Define here the amount (in percent, 0%-100%) of device, that get selected.',
  'heyhue-scene-test-rotator-direction':
    'Define here, in which direction the rotator selector will be running (clockwise or not).',
  'heyhue-scene-test-rotator-speed':
    'Define here the speed (in degrees/second), with that the rotator selector will be running.',
  'heyhue-scene-test-rotator-center':
    'Define here, where the center of the rotator will be.',
  'heyhue-scene-test-rotator-center-x':
    'Define here the fixed center\'s x position (0-1, a fraction of the room, same convention every other position field here uses).',
  'heyhue-scene-test-rotator-center-y':
    'Define here the fixed center\'s y position (0-1, a fraction of the room, same convention every other position field here uses).',
  'heyhue-scene-test-rotator-equalize':
    'Define here, whether every light should get an equal-length turn instead of one proportional to its real angle.',
  'heyhue-scene-test-modifier-sensor-field':
    'Define here, which sensor value (temperature or light level) this modifier should be based on.',
  'heyhue-scene-test-modifier-sensor-op':
    'Define here the operator to be used in this modifier\'s condition.',
  'heyhue-scene-test-modifier-sensor-value':
    'Define here the value to compare the sensor\'s reading against.',
  'heyhue-scene-test-modifier-binary-only-while':
    'Define here, which state the sensor needs to be in for this modifier\'s condition to be met.',
  'heyhue-scene-test-effect-type':
    'Define here, which effect should be used as this rules action.',
  'heyhue-scene-test-gradient-axis':
    'Define here, on which axis the gradient should be applied.',
  'heyhue-scene-test-gradient-stop-0-at':
    'Define here this stop\'s position along the chosen axis (0-1).',
  'heyhue-scene-test-gradient-stop-1-at':
    'Define here this stop\'s position along the chosen axis (0-1).',
  'heyhue-scene-test-sparkle-speed':
    'Define here how often each light re-rolls its own random color, in milliseconds.',
  'heyhue-scene-test-colorloop-speed':
    'Define here how long one full start-to-end color transition should take, in milliseconds.',
  'heyhue-scene-test-colorloop-start-end':
    "Switches which of the two paired color lists you're editing below -- the Nth start color always transitions to the Nth end color, for the same light.",
  'heyhue-scene-test-colorloop-fading':
    'Whether the transition between start and end fades smoothly, or snaps straight from one to the other.',
  'heyhue-scene-test-colorloop-bounce':
    'Whether the cycle eases back to the start color instead of jumping straight there once it reaches the end.',
  'heyhue-scene-test-gradientloop-style':
    'Define here, which gradient style should be be applied ("Linear", "Mirrored", "Diffuse" and "Segmented").',
  'heyhue-scene-test-gradientloop-style-speed':
    'Define here how long one full rotation of the gradient\'s color list should take, in milliseconds.',
  'heyhue-scene-test-pulse-duration':
    'Define here the duration of one full 0 → full → 0 brightness cycle, in milliseconds.',
  'heyhue-scene-test-pulse-fading':
    'Define here, whether the pulse should fade smoothly instead of snapping straight between 0 and full.',
  'edit-heyhue-scene-speed':
    'Define here the dynamic speed for the scene.',
  'edit-heyhue-scene-auto-dynamic':
    'Define here, whether a scene should play automatically on apply.',
  'edit-entertainment-name':
    'Define here the name of your entertainment area.',
  'edit-entertainment-config-type':
    'Define here the type of your entertainment area. The bridge treats all types the same, but Huephoria does not: ' +
    '"Music" areas listen to sound, "Other" areas run racks that need no sound. The remaining types don\'t show up in Huephoria.',
  'huephoria-area-type':
    'Music: for racks that react to sound, such as VU Meter. You capture a browser tab to listen to.\n' +
    'Other: for racks that need no sound, such as Color fade or Fixed color. Nothing has to be captured.\n\n' +
    'You can change the type later on the Entertainment tab.',
  'group-form-name':
    "Define here this room/zone's name -- saved straight to the bridge, same name the official app and every other field/picker here shows.",
  'group-form-archetype':
    "Define here this room's type (e.g. Bathroom, Living room) -- saved to the bridge as metadata.archetype, the same field the official app uses to pick its own room icon. HeyHue doesn't use it for anything itself.",
  'add-device-serial':
    'Either the short 6-character setup code printed on the light/box (hex only -- 0-9 and A-F, never the letter O) or the full 16-character ZigBee id both work here -- the short code is just the tail end of the full id, sent to the bridge exactly as typed either way. Colons/dashes (00:17:88:...) are fine, they\'re stripped automatically.\n',
  'rule-generator-step-selector':
    'Step 1 of building a rule: who does this apply to? Pick which lights/devices this rule should match -- everything, or something narrower like a room, a capability (e.g. "has gradient"), or a physical position.',
  'rule-generator-step-modifiers':
    "Step 2 (optional): any extra condition this rule also needs to pass, on top of the selector above -- a time range, a sensor reading, anything else. Leave empty for a rule that always applies whenever its selector matches.",
  'rule-generator-step-effect':
    'Step 3: what should happen to whatever the selector (and modifiers) matched -- a flat color, a gradient, a blink, and so on.',
  'heyhue-scene-rules-preview':
    "Plays every saved rule's own swatches right here, animated locally using this scene's Dynamic speed -- no room or real light is touched. Useful for a quick look before ever applying anything for real.",
  'heyhue-scene-rule-edit':
    'Loads this rule back into the Rule generator on the left so you can change its selector, modifiers, or effect.',
  'heyhue-scene-rule-remove':
    'Removes this one rule from the scene. The scene itself (and its other rules) stays.',
  'heyhue-scene-create-rule':
    "Saves whatever's currently set up in the Rule generator as a new rule on this scene (or, while editing one, saves your changes to it).",
  'heyhue-scene-groups-apply':
    "Applies this scene's rules once, right now, to every light in whichever room(s)/zone(s) are checked below -- a one-off snapshot, not a running loop.",
  'heyhue-scene-groups-play':
    "Starts this scene running continuously against the checked room(s)/zone(s) -- any dynamic rule (a blink, a gradient loop, ...) keeps animating until Stop is clicked.",
  'heyhue-scene-groups-stop':
    'Stops this scene wherever it was actively playing.',
  'heyhue-scene-groups-override':
    "Remembers the currently-checked room(s)/zone(s) as this scene's own default target, so opening it again later (e.g. from an automation) doesn't need the selection re-made by hand.",
  'heyhue-scene-edit-delete':
    'Permanently deletes this HeyHue scene. Any automation that still points at it will fail to find it afterward.',
  'heyhue-scene-edit-save':
    'Saves this scene\'s name, rules, and settings.',
  'toolbar-fps':
    "Rendered frames/sec, averaged over the last half-second -- not tied to any one tab, so it's also a baseline: the same number elsewhere rules out frame rate as the cause.",
  'toolbar-bridge-busy':
    'Several requests are already queued for the bridge -- things will catch up shortly.',
  'toolbar-kwh':
    'Estimated total power draw across every light right now. Click for the per-room breakdown.',
  'toolbar-bridge-status':
    "Which bridge is currently active and whether it's actually reachable -- the dot turns green when connected, red if paired but unreachable. Click for connection details.",
  'toolbar-queue':
    "This bridge's own request queue -- every request from any tab or background job funnels through it so the bridge is never hit harder than its own configured limit allows. Click for details.",
  'color-stop-list-add':
    'Adds another color to this list.',
  'color-stop-list-swatch':
    "Click a swatch to open its own editor (wheel/White/brightness) to the side -- click it again to close.",
  'color-stop-list-brightness':
    "This one color's own brightness, independent of the others in the list.",
  'color-mode-picker-tabs':
    'Color picks a hue/saturation from the wheel below; White instead picks a point along the warm<->cool color-temperature range.',
  'color-mode-picker-wheel':
    'Drag anywhere in here to pick a color (or, in White mode, a color temperature along the strip).',
  'color-mode-picker-preview':
    "A plain preview of whatever color is currently picked -- not interactive itself.",
  'heyhue-scene-cancel-edit-rule':
    "Stops editing this rule and clears the Rule generator back to a blank slate, without saving any changes made since you started editing it.",
  'heyhue-scene-test-gradient-add-stop':
    "Adds another color stop along the gradient's axis -- each one picks its own color and the position (0-1) along the axis it sits at.",
  'heyhue-scene-test-gradientloop-reversed':
    'Reverses the order of this color list before it gets sent to the light -- the bridge always maps list order to its own physical points, so this flips which end the gradient starts from.',
  'edit-heyhue-scene-name':
    "This scene's own name -- shown everywhere it's picked from (automations, switches, the scene list) and has no connection to any real Hue scene's own name.",
  'heyhue-scene-test-modifier-binary-field':
    'Which kind of sensor this modifier watches -- Motion, Contact (open/closed), or Tamper.',
  'heyhue-scene-test-modifier-time-range':
    'Click either time to set it. The rule only passes while the current time falls inside this range.',
  'heyhue-scene-test-modifier-time-days':
    'Which days of the week this modifier applies on -- leave every day checked (or none) for "every day".',
  'heyhue-scene-test-add-modifier-save':
    "Saves this modifier onto the rule you're building -- a rule can have more than one, all of them must pass for the rule's effect to apply.",
  'heyhue-scene-test-modifier-cancel':
    'Discards this modifier draft without saving it.',
  'heyhue-scene-add-another-rule':
    'Clears the Rule generator back to a blank slate so you can build another rule for this scene, without leaving this panel.',
  'scene-row-swatch':
    "A quick preview of this scene's own stored colors -- not interactive itself.",
  'scene-row-edit':
    'Opens this real Hue scene for editing.',
  'scene-row-remove':
    'Deletes this real Hue scene from the bridge.',
  'edit-scene-name':
    "This real Hue scene's own name, saved straight to the bridge -- the same name the official app shows.",
  'edit-scene-group':
    "Which room or zone this scene belongs to. A real Hue scene's own room/zone is fixed at creation -- there's no way to move it afterward, on the bridge or here.",
  'edit-scene-brightness':
    "Scales every connected light's own stored brightness in this scene -- it doesn't replace any of them individually.",
  'edit-scene-speed':
    "How fast this scene's own dynamic palette (if it has one) cycles when played -- the same 'Dynamische Geschwindigkeit' field the official app exposes.",
  'edit-scene-auto-dynamic':
    "Whether recalling this scene also starts its own dynamic cycling immediately, instead of just applying a static snapshot.",
  'edit-scene-update-current-state':
    "Overwrites this scene's own stored baseline with whatever every connected light is actually showing right now.",
  'edit-scene-connected-light':
    "Click a light to open its own color/brightness editor below, scoped to just this one light within the scene.",
  'edit-scene-light-brightness':
    "This one light's own brightness within the scene, independent of the others.",
  'edit-scene-light-editor-cancel':
    'Closes this light\'s editor without applying any change made since it was opened.',
  'edit-scene-light-editor-apply':
    "Saves this one light's new color/brightness into the scene, right away -- doesn't wait for the form's own Save button.",
  'scene-edit-delete':
    'Permanently deletes this real Hue scene from the bridge.',
  'scene-edit-save':
    "Saves this scene's name, brightness, and dynamic settings.",
  'heyhue-scene-row-swatch':
    "Every color configured across this scene's own rules, strung left to right in rule order -- not interactive itself. A HeyHue scene can hold several rules, each its own color(s), so there's no single \"the\" color the way a real Hue scene has.",
  'heyhue-scene-row-edit':
    'Opens this HeyHue scene for editing.',
  'heyhue-scene-row-remove':
    'Deletes this HeyHue scene. Any automation or switch still pointing at it will fail to find it afterward.',
}
