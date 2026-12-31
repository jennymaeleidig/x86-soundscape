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

## Documentation

- [Automation API](docs/automation-api.md) — the `window.x86` control surface, events, URL parameters, layout definitions, and capability manifest.
- [GLOSSARY.md](GLOSSARY.md) — the domain vocabulary.
- [CODING_STANDARDS.md](CODING_STANDARDS.md) — the code and styling rules.
- [docs/agents/](docs/agents/) — agent workflow and tracking notes.
- [docs/adr/](docs/adr/) — architecture decision records.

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
