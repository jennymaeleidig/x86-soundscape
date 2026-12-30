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
`play`, `pause`, `stop`, `next`, `prev`, `scrollPlaylist`, `setPlaylistScroll`,
`reopenWinamp`, `openWinampWindow`, `closeWinampWindow` and `setWinampLayout`).
`scrollPlaylist(delta)` moves the playlist by whole rows (clamped at both ends),
`setPlaylistScroll(position)` puts that zero-based row at the top, and
`getState().radio.playlistScrollPosition` reports the current top row. The individual Webamp windows (`main`,
`playlist`, `equalizer`, `milkdrop`) can be opened or closed by id, and their
state is reported in `getState().winampWindows`. Desktop Windows can be hidden and
shown with `hide(id)` and `show(id)`; hidden Windows stay mounted so their content
keeps running, stay in `listWindows()` with `visible: false`, and are shown and raised
again by `open(id)` or `show(id)`. Mutations issued before the app is
ready are queued and run in order; failures surface through `x86:error` events.
Layout presets (`default`, `split`, `compact`) can be applied with
`window.x86.applyPreset(name)` or on load with `?preset=`. A Station can be selected with
`/station/<slug>` or `?station=<slug>` (a valid path slug wins), and `?autoplay=1` tunes
the resolved Station after the preset is applied. Query parameters are preserved across
Station selection changes.

Nested namespaces control Ambience (`window.x86.ambience`), the Surfer
(`window.x86.surfer`) and Weather (`window.x86.weather`). Surfer auto-surf can be
set explicitly with `window.x86.surfer.setAutoSurf(true|false)` as well as toggled.
The same methods are available as `x86:command` actions using `namespace.method`
paths, and `getState()` returns the complete JSON-serializable snapshot of the
desktop, radio, Webamp, Ambience, Surfer and Weather state.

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
