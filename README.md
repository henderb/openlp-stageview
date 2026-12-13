# OpenLP stage view (htmx + plain JS)

A custom stage view for [OpenLP](https://openlp.org) 3.x that runs on old and
low-power browsers: smart TVs, signage players (Yodeck on a Raspberry Pi),
old iPads and IE11. The official Angular remote doesn't load on those.

- Plain ES5 JavaScript and plain CSS (no CSS variables, no grid)
- [htmx](https://htmx.org) 1.9.12 is bundled locally, so it works on a network
  with no internet. Browsers too old for htmx get the same screen through plain
  `XMLHttpRequest`.
- Updates live through OpenLP's websocket, and falls back to polling if the
  websocket is blocked

It shows:

- **Current slide:** the text is sized to fill its area automatically
- **Next slide:** kept large so it's readable if the slide change is late. On the
  last slide of an item it shows **Next: _title of the next service item_**
- **Verse order** in the header (V1 C1 V2 C1 …) with the live slide highlighted
- **Service order** sidebar, a clock and BLANK / THEME / DESKTOP / OFFLINE badges
- **Presentations:** slide notes, and slide images when OpenLP's thumbnails
  setting is on

## Install

Copy this folder into the `stages` folder inside OpenLP's data folder (in
OpenLP: *Tools → Open Data Folder*). Don't put it in `remotes`, which belongs to
the official remote and gets replaced when that updates.

```
<OpenLP data folder>/stages/htmx-stage/stage.html
                                      /stage.js
                                      /stage.css
                                      /htmx.min.js
```

Then open the following URL, keeping the trailing slash:

```
http://<openlp-ip>:4316/stage/htmx-stage/
```

The folder name is the last part of the URL, so name the folder whatever you
like.

After you update the files, bump the `?v=` number on `stage.css` / `stage.js`
in `stage.html`, so TV browsers don't keep showing cached copies.

## URL options

Combine them like `?align=left&scale=1.3&safe=2`.

### Behaviour

| Option | Default | |
|---|---|---|
| `clock=12\|24` | OpenLP's setting | clock format |
| `align=left\|center\|right` | `center` | slide text alignment |
| `plain=1` | off | plain lyrics, without OpenLP's formatting HTML |
| `colors=0` | on | drop formatting-tag colours. By default they're kept, but colours too dark for a black stage (`{b}` black, `{bl}` blue, `{pp}` purple) are lightened |
| `poll=1` | off | never use the websocket, always poll |
| `reload=H` | `12` | reload every H hours to free memory on long-running players. It waits until the slide hasn't changed for a minute and only reloads if OpenLP answers. `0` = never |
| `htmx=0\|1` | auto | force the plain-XHR path / force htmx |

### Sizes

`px` values are multiplied by `scale`.

| Option | Default | |
|---|---|---|
| `scale` | `1` | multiply every px size (try `0.7` on 720p, `1.5` on big TVs) |
| `safe` | `0` | % kept clear at every edge (TV overscan) |
| `header` | `56` px | header height; clock and title follow it |
| `clocksize` / `titlesize` | `36` / `26` px | clock / item title |
| `sidebar` | `24` % | sidebar width, `0` hides it (`service=0` also works) |
| `servicesize` | `20` px | service list text |
| `labelsize` | `18` px | NEXT / SERVICE labels |
| `split` | `58` % | current slide's share of the slide area; next gets the rest |
| `notes` | `20` % | presentation notes band, `0` hides it |
| `notessize` | `22` px | notes text |
| `curmax` / `nextmax` | `30` / `45` % | largest text, as % of its area's height (text still shrinks to fit) |

## Running unattended

- **Blanking:** blanking OpenLP's main screen doesn't hide the stage text. A
  BLANK badge shows instead.
- **Connection lost:** if OpenLP can't be reached for about 5 seconds an OFFLINE
  badge appears, and it reconnects on its own.
- **Clock:** if the player's clock is more than about 90 s off (common with no
  internet for time sync), the clock follows the OpenLP PC's clock instead. It
  still uses the player's timezone.
- **Dropped websockets:** a 30-second check catches connections a TV dropped
  without closing, and the page refreshes when the screen wakes from standby.
- **OpenLP must be running when the player first loads the page.** If it isn't,
  the browser shows its own error page, which this page can't recover from.
  Start OpenLP first, or set the player (e.g. Yodeck) to reload the page
  periodically.

## Not yet

- Chords

## Requirements

OpenLP 3.x (API v2, websocket on port 4317 by default). Built against OpenLP's
current API source.

htmx is © Big Sky Software, distributed under the Zero-Clause BSD licence (see
`htmx.LICENSE`).
