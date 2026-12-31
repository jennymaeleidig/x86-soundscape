# Automation API

`window.x86` exposes a synchronous control surface for the desktop: Windows,
Pop-ups, radio and Webamp playback, Ambience, the Surfer, Weather, layout
presets, and declarative layouts. Every action is also reachable through the
`x86:command` event and `invoke(action, args?)`, using the same registry,
validation, queue, and error rules.

The vocabulary in [GLOSSARY.md](../GLOSSARY.md) applies throughout this file:
**Station**, **Tune**, **Playback state**, **Window**, **Active Window**,
**Pop-up**, **Feature**, **Action**, **Ambience**, **Sound**, **Held**,
**Surfer**, **Channel**, and **Weather source**. Automation terms are defined as
**Automation API**, **Action path**, **Capability manifest**, **Layout
definition**, and **Preset**.

## Quick start

Run the first command from the page, from the browser console, or through a
script driving the tab. Mutations issued before the app is ready are queued in
order.

```ts
await window.x86.whenReady();
window.x86.applyPreset("split");
window.x86.playRadio("soma-fm-groove-salad");
```

Or configure a fresh page from its URL:

```text
https://x86-soundscape.jenny-page.online/?preset=compact&autoplay=1&station=soma-fm-groove-salad
```

## Readiness and queueing

`window.x86` exists as soon as `AutomationService` is constructed. Mutating
actions called before the app is ready are pushed onto a queue without being
validated; the queue is flushed in order after initial setup, and each failure
is reported through `x86:error` and `console.error`. Once ready, a mutating or
read action validates its arguments immediately and throws to a direct caller.
`x86:command` catches the same failures and reports them through `x86:error`.

Startup order is: the initial Station link is applied, the URL's `?preset=`
and `?autoplay=1` are queued, any mutations queued before readiness are
appended after them, the combined queue runs, and the app becomes ready
(`getState().ready === true`). `x86:ready` is then dispatched on `window`, and
pending `whenReady()` promises resolve.

`invoke(action, args?)` runs an action by path through the same registry as a
direct call. Unknown paths throw `Unknown automation action "<path>"`.
`invoke` itself is read-only: invoking a mutating action before readiness
queues it, and invoking one after readiness runs or throws synchronously.

## Events

### `x86:ready`

Dispatched on `window` once after initial setup and the startup queue complete.
It has no detail.

### `x86:command`

Listen on `window` and dispatch a `CustomEvent` with detail
`{ action: string, args: unknown[] }`. `action` must be a string and `args` an
array; the action path is looked up in the registry and called with positional
arguments. An invalid detail, unknown path, or thrown validation or action
error reports through `x86:error`; it does not throw from the event listener.

```ts
window.dispatchEvent(
  new CustomEvent("x86:command", {
    detail: { action: "applyPreset", args: ["compact"] },
  }),
);
```

### `x86:error`

Dispatched on `window` with detail `{ action: string, message: string }` when a
queued mutation, an `x86:command`, or a URL bootstrap action fails. The failure
is also logged with `console.error`. Direct API calls after readiness throw
instead of dispatching this event.

## State

`getState()` returns the complete JSON-serializable snapshot. Before readiness,
the snapshot uses default values and reports `ready: false`.

| Field | Shape |
| --- | --- |
| `ready` | `boolean` — whether startup has completed |
| `windows` | `WindowSnapshot[]` — open Windows in open-set order, each `{ id, active, visible, bounds: { x, y, w, h } }` |
| `popUp` | external Feature id of the active Pop-up, or `null` |
| `radio` | `{ playbackState: "playing" \| "paused" \| "none", currentStation: Station \| null, selectedStation: Station \| null, playlistScrollPosition: number }` |
| `winampWindows` | per-id (`main`, `playlist`, `equalizer`, `milkdrop`) `{ open: boolean, position: { x, y }, size: [w, h], shade: boolean }` |
| `ambience` | `{ sound: Sound \| null, volume: number, muted: boolean, playing: boolean }` |
| `surfer` | `{ channel: { name, collections }, autoSurf: boolean, intervalMinutes: number, videoUrl: string \| null }` |
| `weather` | `{ app: string, location: string }` |

`playbackState` uses the three words `playing`, `paused`, and `none`.
`none` covers stopped, ended, closed, and never-tuned states. A **Station** is
tuned when `playbackState` is `playing` or `paused`; selection
(`selectedStation`) is separate from tuning. `currentStation` is the Station
that Now Playing names.

`listWindows()` and `getState()` return plain objects: `Station` descriptors
and `Sound` records are copied, and the snapshot can be passed to
`JSON.stringify`.

## Reference

All argument validation and JSON Schemas come from the same registry that
publishes `getCapabilities()`. Unless stated otherwise, a mutating action
returns `undefined`.

### Window actions

Managed Window ids are the Feature ids that open a Window: `about`,
`announcements`, `visualizer`, and `weather`. Feature ids are matched case-insensitively by the runtime; the manifest
catalogs and schemas list lowercase ids. An unknown id throws
`Unknown Feature "<id>"`, and a Feature without a Window throws
`Feature "<id>" has no Window`.

#### `open`

```ts
open(id: string, bounds?: WindowBounds): void
```

Opens the Feature's Window, or for an already-open Window sets any supplied
bounds, shows it if hidden, and raises it. `bounds` is a partial
`{ x?, y?, w?, h? }` in desktop-relative pixels; omitted fields keep their
current values and all supplied fields must be finite numbers. The first open
seeds only the supplied fields and leaves the rest to the cascade and shape
defaults.

#### `close`

```ts
close(id: string): void
```

Closes the Window and destroys its content. Closing a closed Window is a
no-op.

#### `hide`

```ts
hide(id: string): void
```

Hides an open Window without unmounting it or stopping its content; hidden
Windows stay in `listWindows()` with `visible: false`. Hiding a closed Window
is a no-op.

#### `show`

```ts
show(id: string): void
```

Shows a hidden open Window and raises it. Showing a closed or already-visible
Window is a no-op.

#### `raise`

```ts
raise(id: string): void
```

Brings a visible open Window to the front. Raising a closed, hidden, or
already-active Window is a no-op. `active` in Window snapshots marks the last
visible Window.

#### `setBounds`

```ts
setBounds(id: string, bounds: WindowBounds): void
```

Sets supplied bounds fields on an open Window, merging omitted fields from its
current geometry. Bounds are validated as finite numbers before applying.
Setting bounds on a closed Window is a no-op.

#### `listWindows`

```ts
listWindows(): WindowSnapshot[]
```

Returns every open Window in open-set order with its lowercase external id,
`active` flag, `visible` flag, and resolved desktop-relative `bounds`.
Returns `[]` before readiness.

### Pop-up actions

Pop-up ids are `about` and `announcements`. An unknown Feature id throws
`Unknown Feature "<id>"`; a Feature with a Pop-up view is required, otherwise
`Feature "<id>" has no Pop-up view`.

#### `openPopUp`

```ts
openPopUp(id: string): void
```

Opens the named Feature's Pop-up. Opening a Pop-up replaces the current one.

#### `closePopUp`

```ts
closePopUp(): void
```

Closes the active Pop-up. Closing when none is open is a no-op.

### Radio and playback actions

Station slugs are listed in the [manifest](#capability-manifest) and the
[Station catalog](#catalogs). An unknown slug throws
`Unknown Station slug "<slug>"`. Playback actions are guarded by the current
**Playback state** and never throw for a valid no-op.

#### `playRadio`

```ts
playRadio(slug?: string): void
```

The Play Radio **Action**'s own **Gesture**. With a slug, tunes that Station
and plays it (same as `tuneStation(slug)`). Without a slug, tunes the selected
Station and plays it; when no Station is selected, loads the whole playlist
and plays it with no Station selected. Reopens the player as needed.

#### `tuneStation`

```ts
tuneStation(slug: string): void
```

Resolves the Station by slug, reopens the player, tunes that Station, and
plays it. The slug must be a string; a non-string throws
`tuneStation: Station slug must be a string`, and an empty or unknown slug
throws `Unknown Station slug "<slug>"`.

#### `play`

```ts
play(): void
```

Starts or resumes playback. On a player that has never been tuned, delegates
to `playRadio()` (tunes the selected Station or the playlist). Otherwise, if
the selected Station (or first Station) differs from the Station Now Playing
names, tunes that Station; if already playing, is a no-op; if closed, reopens; then plays.
It keeps playing on a second press and never acts as a play/pause toggle.

#### `pause`

```ts
pause(): void
```

Pauses only when playback is `playing`; in every other state it is a no-op.
Paused playback keeps the Station tuned, suspends Now Playing, and freezes the
Stream clock.

#### `stop`

```ts
stop(): void
```

Stops playback and clears the tuned Station. Stop is not a gesture that tunes.
The selected Station is kept.

#### `togglePlayback`

```ts
togglePlayback(): void
```

One atomic control: if playing, calls `pause()`; otherwise calls `play()`. It
therefore pauses a playing player and otherwise plays or resumes with the same
semantics as `play()`.

#### `next`

```ts
next(): void
```

Advances to the next track in the playlist and auto-plays it.

#### `prev`

```ts
prev(): void
```

Moves to the previous playlist track and auto-plays it.

#### `scrollPlaylist`

```ts
scrollPlaylist(delta: number): void
```

Moves the playlist view by `delta` whole rows, clamped at both ends. `delta`
must be an integer; otherwise it throws
`scrollPlaylist: delta must be an integer`.

#### `setPlaylistScroll`

```ts
setPlaylistScroll(position: number): void
```

Puts the zero-based row `position` at the top of the playlist, clamped to the
reachable range (`0` through the maximum top row for the current playlist
length and playlist window size). `position` must be an integer; otherwise it throws
`setPlaylistScroll: position must be an integer`. The current top row is
reported as `getState().radio.playlistScrollPosition`.

#### `reopenWinamp`

```ts
reopenWinamp(): void
```

Reopens the Webamp player if it is closed, keeping its playlist.

#### `openWinampWindow`

```ts
openWinampWindow(id: WinampWindowId): void
```

Opens one Webamp window by id: `main`, `playlist`, `equalizer`, or `milkdrop`.
Opening `main` on a closed player reopens the player first. Opening an
already-open window is a no-op. Invalid ids throw
`Unknown Webamp window id "<id>"`.

#### `closeWinampWindow`

```ts
closeWinampWindow(id: WinampWindowId): void
```

Closes one Webamp window by id. Closing an already-closed window is a no-op.
Invalid ids throw as for `openWinampWindow`.

#### `setWinampLayout`

```ts
setWinampLayout(layout: WinampLayout): void
```

Sets only the positions of the Webamp windows. `layout` is one of:

- `"top-left"` — stacks the windows at the top-left of the mount;
- `"center"` — centres the stacked group in the mount; throws
  `Winamp mount is missing or not rendered` when no rendered mount is
  available;
- a partial position map `{ main?: { x, y }, playlist?: { x, y },
  equalizer?: { x, y }, milkdrop?: { x, y } }` — sets the supplied windows
  absolutely and leaves omitted windows unchanged.

Positions must be finite numbers; invalid layouts or window ids throw.

### Ambience actions

Ambience is the **Action** that plays a randomly selected looping vintage
computer **Sound**. A **Held** Sound is what resumes after Stop, a refused
load, or unmute; one Sound at a time, and only `ambience.shuffle` replaces it.
Level is kept between `0.10` and `1.00` in hundredths; mute is the only
silence. A refused or blocked audio load leaves the Sound held and sets
`playing: false`.

#### `ambience.play`

```ts
play(): void
```

Resumes the held Sound, or draws a random Sound if none is held, and starts
playback. Already playing is a no-op.

#### `ambience.stop`

```ts
stop(): void
```

Halts playback and releases the audio element, keeping the held Sound. Already
stopped is a no-op.

#### `ambience.toggle`

```ts
toggle(): void
```

Running → stop; stopped → resume the held Sound or draw one. This is the
Applet and Menu toggle.

#### `ambience.mute`

```ts
mute(): void
```

The mute toggle: audible while playing → mute; otherwise clear mute and make
sure playback is running. This is the Menu mute control; `ambience.toggle`
controls playback instead. Use `ambience.setMuted` to set the flag without
changing playback.

#### `ambience.setMuted`

```ts
setMuted(muted: boolean): void
```

Sets the mute flag without changing playback. A non-boolean throws
`ambience.setMuted: muted must be a boolean`. Setting the existing value is a
no-op.

#### `ambience.setVolume`

```ts
setVolume(volume: number): void
```

Sets the absolute level, rounded to the nearest hundredth and clamped to
`0.10`–`1.00`. A non-number throws `ambience.setVolume: volume must be a
number`; a non-finite number throws
`setVolume: volume must be a finite number`.

#### `ambience.volumeUp`

```ts
volumeUp(): void
```

Raises the level by `0.10`, clamped at `1.00`, and clears mute so louder
always produces sound.

#### `ambience.volumeDown`

```ts
volumeDown(): void
```

Lowers the level by `0.10`, clamped at `0.10`. It never mutes.

#### `ambience.shuffle`

```ts
shuffle(): void
```

Picks a new random Sound, replaces the held Sound, and plays it. If the sound
library is empty, warns, releases the element, and sets `sound: null` and
`playing: false`.

#### `ambience.state`

```ts
state(): AmbienceStateSnapshot
```

Returns `{ sound: Sound | null, volume, muted, playing }`.

### Surfer actions

The **Surfer** cycles the selected **Channel** and fetches a random archive.org
video for it.

#### `surfer.next`

```ts
next(): void
```

Advances to the next Channel in cycle order, starts a fresh fetch, and resets
the auto-surf countdown.

#### `surfer.setAutoSurf`

```ts
setAutoSurf(autoSurf: boolean): void
```

Enables or disables auto-surf. Enabling schedules `next()` after the current
`intervalMinutes`; disabling clears the timer. A non-boolean is rejected by
validation, and setting the existing value is a no-op.

#### `surfer.toggleAutoSurf`

```ts
toggleAutoSurf(): void
```

Flips auto-surf.

#### `surfer.setInterval`

```ts
setInterval(minutes: number): void
```

Sets the auto-surf interval in minutes. Allowed values are `1`, `5`, `10`,
`15`, and `30`. A non-number throws `surfer.setInterval: minutes must be a
number`; a numeric value outside the allowed list throws a `RangeError`
naming the allowed values. Changing the interval while auto-surf is on
reschedules the timer; setting the existing value is a no-op.

#### `surfer.state`

```ts
state(): SurferStateSnapshot
```

Returns `{ channel: { name, collections }, autoSurf, intervalMinutes,
videoUrl }`.

### Weather actions

Weather sources are `ws4kp` (WeatherStar 4000+) and `retro` (RetroCast). Only
`ws4kp` accepts a location parameter; `retro` always loads its fixed page.

#### `weather.toggle`

```ts
toggle(): void
```

Switches to the other Weather source.

#### `weather.setApp`

```ts
setApp(id: string): void
```

Sets the active Weather source by id. Unknown ids throw
`Unknown Weather source "<id>"`. Setting the active source is a no-op.

#### `weather.setLocation`

```ts
setLocation(location: string): void
```

Sets the Weather location for a source that accepts one (`ws4kp`). On a source
that does not accept a location (`retro`) it is a no-op. A non-string throws
`weather.setLocation: location must be a string`. Setting the existing value
is a no-op.

### Layout actions

A **Layout definition** is one declarative description of managed Windows and
Webamp, Weather, Surfer, and Ambience state. `applyLayout` validates the entire
definition before mutating anything; invalid input throws without partial
application. A fully specified definition is deterministic from any prior
state; omitted sections and bounds leave prior state untouched, and
`ambience.playing: true` can draw a random Sound when none is held.

#### `applyPreset`

```ts
applyPreset(name: string): void
```

Applies one named **Preset** (`default`, `split`, `compact`). The preset is
resolved against the current desktop size and applied through the same layout
definition implementation as `applyLayout`. Unknown names throw
`Unknown layout preset "<name>"`. If the desktop bounds are not published yet,
it throws `applyPreset: Desktop bounds are not published yet`.

| Preset | Windows | Winamp layout |
| --- | --- | --- |
| `default` | none (closes unlisted managed Windows) | `center` |
| `split` | `announcements` and `visualizer` side by side | `center` |
| `compact` | `about` bottom-left and `weather` top-right | `top-left` |

Because a preset supplies a `windows` list, omitted managed Windows are closed
unless the layout says otherwise; `default`'s empty list therefore closes every
managed Window.

#### `applyLayout`

```ts
applyLayout(definition: LayoutDefinition): void
```

Validates and applies one layout definition. Top-level fields are `windows`,
`unlistedWindows`, `winamp`, `weather`, `surfer`, and `ambience`. Unknown
fields are rejected. Omitted sections leave their state untouched.

**Windows.** `windows` is an ordered list of directives; each requires an
`id` and accepts `state` (or alias `action`) and `bounds`. Managed Window ids
are `about`, `announcements`, `visualizer`, and `weather`; duplicate ids,
unknown Features, Features without a Window, and entries supplying both
`state` and `action` are rejected. `state` defaults to `open`:

- `open` — mount a closed Window, show a hidden one, set supplied bounds, and
  raise it.
- `close` (`closed`) — destroy the Window if open.
- `hide` (`hidden`) — for an open Window, set supplied bounds, reveal and raise
  it, then hide it; a closed Window is left closed.
- `show` (`shown`) — for an open Window, set supplied bounds and raise/show it;
  a closed Window is not mounted.

Directives apply in list order. When `windows` is present, managed Windows
omitted from the list are closed unless `unlistedWindows` is `"keep"`. When
`windows` is absent, managed Windows are left untouched. Omitted bounds fields
keep their current values.

**Winamp.** `winamp` is either a bare layout (`"top-left"`, `"center"`, or a
partial position map) or an object with:

- `windows` — per-window open state for any supplied `main`, `playlist`,
  `equalizer`, or `milkdrop` keys; omitted keys are unchanged.
- `layout` or its alias `positions` — a named layout or partial position map;
  supplying both is rejected.

Applying `winamp.windows` calls `openWinampWindow` or `closeWinampWindow` for each supplied key, following their rules.

**Weather.** `weather.app` must be `ws4kp` or `retro`; `weather.location` is a
string. Applied as `setApp` then `setLocation`, so a location change takes
effect only when the resulting source accepts one.

**Surfer.** `surfer.autoSurf` is a boolean; `surfer.intervalMinutes` (alias
`interval`) must be one of `1`, `5`, `10`, `15`, `30`; supplying both alias
names is rejected. Applied as `setAutoSurf` then `setInterval` when supplied.

**Ambience.** `ambience.playing` and `ambience.muted` are booleans; `ambience.volume`
is a finite number applied with the `setVolume` clamp. Applied in the order
`playing`, `muted`, `volume`: `playing: true` calls `play()` and `false` calls
`stop()`, which keeps the held Sound.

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

### Introspection actions

#### `getState`

```ts
getState(): AutomationState
```

Returns the complete JSON-serializable snapshot described in
[State](#state). Before readiness it returns default values with
`ready: false`.

#### `whenReady`

```ts
whenReady(): Promise<AutomationState>
```

Resolves with the ready `getState()` snapshot. If already ready, resolves
immediately; otherwise waits until startup completes.

#### `invoke`

```ts
invoke(action: string, args?: unknown[]): unknown
```

Runs any action path through the same registry, argument validation, queueing,
and error semantics as direct calls and `x86:command`. `args` is a positional
array and defaults to `[]`; a non-string action or non-array args is rejected.
Unknown paths throw synchronously. Use `invoke` for paths that have no direct
method on `window.x86`, or for generic event-driven clients; direct calls and
`x86:command` remain equivalent.

#### `getCapabilities`

```ts
getCapabilities(): CapabilityManifest
```

Returns the versioned, JSON-serializable **Capability manifest**: `apiVersion`,
`schemaVersion`, every action path with its argument JSON Schema and
`mutating` flag, the layout definition schema, and the catalogs below. The
same manifest is checked in at
[`src/assets/automation-capabilities.json`](../src/assets/automation-capabilities.json)
and served at `/assets/automation-capabilities.json`; a test keeps the file
identical to the live registry. Current versions: `apiVersion: "1.1"`,
`schemaVersion: "1.0"`.

## Capability manifest

The manifest has this top-level shape:

```ts
interface CapabilityManifest {
  schemaVersion: string;
  apiVersion: string;
  actions: Record<
    string,
    { mutating: boolean; args: JsonSchema; description?: string }
  >;
  catalogs: CapabilityCatalogs;
  layoutDefinitionSchema: JsonSchema;
}
```

Action paths are sorted alphabetically. `args` is a positional schema
(`prefixItems`, `minItems`, `maxItems`, `items: false`) matching the arguments
accepted by the corresponding method, event, or `invoke` call; Window id
schemas enumerate the lowercase catalog ids, while runtime lookup is
case-insensitive. Only `applyLayout`,
`whenReady`, `invoke`, and `getCapabilities` carry a `description` in the
current manifest.

### Catalogs

| Catalog | Values |
| --- | --- |
| `featureIds` | `about`, `announcements`, `visualizer`, `webamp`, `playradio`, `ambience`, `weather` |
| `managedWindowIds` | `about`, `announcements`, `visualizer`, `weather` |
| `popUpIds` | `about`, `announcements` |
| `winampWindowIds` | `main`, `playlist`, `equalizer`, `milkdrop` |
| `presets` | `default`, `split`, `compact` |
| `surferIntervals` | `1`, `5`, `10`, `15`, `30` |
| `weatherSourceIds` | `ws4kp`, `retro` |
| `weatherSources` | `{ id, displayName, acceptsLocationParam }` for each Weather source |
| `stations` | `{ slug, artist, title }` for each Station (see below) |

Station catalog entries (from the manifest at the time of writing; the
manifest is authoritative):

| Slug | Artist | Title |
| --- | --- | --- |
| `wrir-97-3fm-richmond-va` | WRIR 97.3FM | Richmond, VA |
| `soundlink-satellaview` | SoundLink+ | Satellaview+ |
| `soma-fm-groove-salad` | soma fm | Groove Salad |
| `soma-fm-groove-salad-classic` | soma fm | Groove Salad Classic |
| `locafm-ambient` | LOCAFM | Ambient |
| `soma-fm-vaporwaves` | soma fm | Vaporwaves |
| `nightwave-plaza-online-vaporwave-radio` | Nightwave Plaza | Online Vaporwave Radio |
| `isekoi-radio-live` | Isekoi Radio | live |
| `isekoi-radio-non-stop-ambient` | Isekoi Radio | Non Stop Ambient |
| `isekoi-radio-chill-zone` | Isekoi Radio | Chill Zone |
| `nts-mixtapes-labyrinth` | NTS Mixtapes | Labyrinth |
| `nts-mixtapes-field-recordings` | NTS Mixtapes | Field Recordings |
| `nts-1-live` | NTS 1 | live |
| `nts-2-live` | NTS 2 | live |
| `9128-live` | 9128 | live |
| `dinamo-fm-locodyno` | dinamo.fm | locodyno |
| `dinamo-fm-sleep` | dinamo.fm | sleep |
| `underground-kollektiv-live` | Underground Kollektiv | live |
| `guias-sonoras-experimental-ambient` | Guias Sonoras | Experimental Ambient |
| `guias-sonoras-dom-fox-is-sleeping` | Guias Sonoras | Dom Fox Is Sleeping |
| `modular-station-live` | Modular Station | live |
| `kosmik-dstroyer-soul-massage` | KOSMIK DSTROYER | SOUL MASSAGE |
| `kosmik-dstroyer-dnb-jungle` | KOSMIK DSTROYER | DNB / JUNGLE |
| `trip-radio-live` | trip radio | live |
| `toriiya-birdhause` | 鳥家 | BirdHause |

Weather sources:

| Id | Display name | Accepts location |
| --- | --- | --- |
| `ws4kp` | WeatherStar 4000+ | yes |
| `retro` | RetroCast | no |

## Station links and URL surface

A **Station link** is a shareable URL that names a Station by its stable slug.
Opening one selects that Station in the player, opens the player and
playlist when closed, and reveals the Station in the playlist without tuning
or playing it. The address stays in step with the selected
Station.

- `/station/<slug>` — selects the Station by path slug.
- `?station=<slug>` — fallback when the path does not name a valid Station. A
  valid path slug wins over a valid query slug.
- Selection changes replace the current history entry with `/station/<slug>`
  or `/`, preserving the current query string and hash, so clicking Stations
  never grows the Back stack.
- Invalid Station URLs canonicalise the path to `/`, preserve query and hash,
  and clear the selection. A valid initial Station link is left as loaded
  until a selection change writes the canonical path.
- Tuning a Station moves the selection to the tuned Station.
- Escape clears the current playlist selection.

Startup parameters:

- `?preset=<name>` applies a named Preset at startup before queued commands;
  invalid names surface through `x86:error`.
- `?autoplay=1` tunes the Station resolved from the Station link (or current
  selection) after the Preset is applied. If no Station resolves, it logs a
  warning and does nothing. Browser autoplay rules still apply (see below).
- Query parameters are preserved across Station selection changes.

## Browser autoplay limitation

Webamp's internal media play swallows the browser's `NotAllowedError` and sets
its player status to `PLAYING` regardless, so no rejection is observable
through Webamp's public API. The automation layer does not inspect Webamp's
internal media element or claim to detect blocked playback. Programmatic `play` and
`tuneStation` work when the browser allows autoplay — for example, Chromium
launched with autoplay allowed
(`--autoplay-policy=no-user-gesture-required`) or after a real **Gesture**.
