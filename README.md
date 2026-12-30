# x86 Soundscape

An Internet radio and collage.

https://x86-soundscape.jenny-page.online/

## Development

Setup:

`npm install`

Run dev server locally:

`ng serve --open`

Format:

`npm run pretty`

Deploy:

`ng deploy`

Publishes to GitHub Pages at https://x86-soundscape.jenny-page.online/ (custom domain, served at root). `angular-cli-ghpages` writes the CNAME and uses `baseHref: "/"` — do not change it to a repo-subpath like `/x86-soundscape/`, or the site 404s.

## Automation API

`window.x86` exposes a synchronous automation surface for the desktop, including flat
Window, Pop-up, radio and Webamp controls (`playRadio(slug?)`, `tuneStation(slug)`,
`play`, `pause`, `stop`, `togglePlayback`, `next`, `prev`, `scrollPlaylist`,
`setPlaylistScroll`, `reopenWinamp`, `openWinampWindow`, `closeWinampWindow` and
`setWinampLayout`). `togglePlayback()` atomically pauses a playing player and otherwise
plays or resumes with the same semantics as `play()`. `scrollPlaylist(delta)` moves the
playlist by whole rows (clamped at both ends), `setPlaylistScroll(position)` puts that
zero-based row at the top, and `getState().radio.playlistScrollPosition` reports the
current top row. The individual Webamp windows (`main`, `playlist`, `equalizer`,
`milkdrop`) can be opened or closed by id, and their state is reported in
`getState().winampWindows`. Desktop Windows can be hidden and shown with `hide(id)`
and `show(id)`; hidden Windows stay mounted so their content keeps running, stay in
`listWindows()` with `visible: false`, and are shown and raised again by `open(id)`
or `show(id)`. Closing with `close(id)` instead destroys the Window.

Mutations issued before the app is ready are queued and run in order; failures surface
through `x86:error` events. Layout presets (`default`, `split`, `compact`) can be
applied with `window.x86.applyPreset(name)` or on load with `?preset=`. A Station can
be selected with `/station/<slug>` or `?station=<slug>` (a valid path slug wins), and
`?autoplay=1` tunes the resolved Station after the preset is applied. Query parameters
are preserved across Station selection changes.

### Declarative layouts

`window.x86.applyLayout(definition)` (also the `x86:command` action `applyLayout`)
applies one caller-supplied layout, and the built-in presets use the same implementation.
The entire definition is validated before anything mutates; invalid input rejects without
partial application. Applying the same definition from any prior state converges to the
same state.

```json
{
  "windows": [
    { "id": "about", "state": "hide" },
    { "id": "visualizer", "state": "open", "bounds": { "x": 40, "y": 40, "w": 420, "h": 420 } }
  ],
  "winamp": {
    "windows": { "main": true, "playlist": true, "equalizer": false, "milkdrop": false },
    "layout": { "main": { "x": 10, "y": 20 } }
  },
  "weather": { "app": "ws4kp", "location": "Richmond, VA, USA" },
  "surfer": { "autoSurf": true, "intervalMinutes": 15 },
  "ambience": { "playing": true, "muted": false, "volume": 0.5 }
}
```

- **Managed Windows:** `windows` is an ordered list of directives. `state` defaults to
  `open` (mount if closed, show if hidden, set bounds, raise); `close` destroys an open
  Window; `hide` hides an open Window without unmounting it and is a no-op for a closed
  Window; `show` reveals and raises an open Window without mounting a closed one.
  `closed`, `hidden`, and `shown` are accepted aliases. When `windows` is present,
  managed Windows omitted from the list are closed unless `unlistedWindows` is
  `"keep"`; when `windows` is absent, managed Windows are left untouched. Omitted
  `bounds` fields keep their current values.
- **Winamp:** `winamp.windows` sets per-window open state for any supplied
  `main`, `playlist`, `equalizer`, or `milkdrop` keys and leaves omitted ones
  unchanged. `winamp.layout` (or its alias `positions`) accepts `"top-left"`,
  `"center"`, or a partial `{ windowId: { x, y } }` map.
- **App state:** Weather source `weather.app` and `weather.location`; `surfer.autoSurf` and
  `surfer.intervalMinutes` (alias `interval`) using the allowed interval presets;
  `ambience.playing`, `ambience.muted`, and `ambience.volume` (clamped). Weather
  Window visibility is deterministic through the managed-window directives rather than
  the `weather.toggle()` UI toggle.
- Omitted sections leave their state untouched. `surfer` accepts `1`, `5`, `10`,
  `15` or `30` minutes.

Nested namespaces control Ambience (`window.x86.ambience`), the Surfer
(`window.x86.surfer`) and Weather (`window.x86.weather`). Surfer auto-surf can be
set explicitly with `window.x86.surfer.setAutoSurf(true|false)` as well as toggled.
Ambience has absolute setters `ambience.setMuted(boolean)` and
`ambience.setVolume(number)` (rounded and clamped to 0.10–1.00) alongside its existing
toggles. The same methods are available as `x86:command` actions using
`namespace.method` paths, and `getState()` returns the complete JSON-serializable
snapshot of the desktop, radio, Webamp, Ambience, Surfer and Weather state.

### Capabilities, readiness and invocation

`window.x86.getCapabilities()` returns a versioned, JSON-serializable capability
manifest: API and schema versions, every action path (including namespace actions) with
its argument JSON Schema, the layout definition schema, and catalogs for feature ids,
managed Window ids, Pop-up ids, Winamp window ids, preset names, Station slugs with
descriptor metadata, Weather sources and allowed Surfer intervals. The same manifest is
checked in at [`src/assets/automation-capabilities.json`](src/assets/automation-capabilities.json)
and served at `/assets/automation-capabilities.json`; a test keeps it identical to the
live registry.

`window.x86.whenReady()` returns a promise resolving to the ready `getState()` snapshot,
so clients can await readiness instead of polling. `window.x86.invoke(action, args?)`
runs any action path through the same registry, validation, queueing and error semantics
as direct calls and `x86:command`.

### Browser autoplay limitation

Webamp's internal media play swallows the browser's `NotAllowedError` and sets its
player status to `PLAYING` regardless, so no rejection is observable through Webamp's
public API. The automation layer does not reach into Webamp internals or claim to
detect blocked playback. Programmatic `play` and `tuneStation` work when the browser
allows autoplay — for example, Chromium launched with autoplay allowed
(`--autoplay-policy=no-user-gesture-required`) or after a real Gesture.

## Credits and Shoutouts

- [system.css](https://sakofchit.github.io/system.css/)
- [webamp](https://github.com/captbaritone/webamp)
- [Infinite Mac](https://infinitemac.org/1984/System%201.0)
- [Macintosh Repository](https://emulate-in-browser.macintoshrepository.org/?macmodel=4&disk1=System11.dsk&disk2=system-mfs-blank.dsk)
- [Susan Kare](https://kare.com/apple-icons/)
- [hirudov2d](https://youtu.be/BlFnGgZHPzY)
- [ookamithewolf1](https://www.smspower.org/forums/19228-SMSBoxTemplate)
- [winamp skin](https://skins.webamp.org/skin/d4401c823e6ba7e5888519d19dd44d8e/classic_mac_v1.wsz/)
- [aleclownes](https://aleclownes.com/2017/02/01/crt-display.html)
- [WeatherStar 4000+ by netbymatt](https://github.com/netbymatt/ws4kp/)
- [RetroCast by Lee Martin / The Weather Channel](https://weather.com/retro/)
- “Chicago 12” font by Damien Guard, licensed under [CC BY-SA 3.0](http://creativecommons.org/licenses/by-sa/3.0/), from [FontStruct](https://fontstruct.com/fontstructions/show/918536)
- “Geneva 9” font by Kelsey Higham, licensed under [CC BY 3.0](http://creativecommons.org/licenses/by/3.0/), from [FontStruct](https://fontstruct.com/fontstructions/show/349277)
