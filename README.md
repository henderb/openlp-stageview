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

- **Current slide:** the same text size on every slide (adjustable). A slide too
  long to fit shrinks just enough, rather than being cut off
- **Next slide:** kept large so it's readable if the slide change is late. It
  never shrinks; a long one runs off the bottom of the screen. On the last slide
  of an item it shows **Next: _title of the next service item_**
- **Verse order** in the header (V1 C1 V2 C1 …) with the live slide highlighted
- **Service order** sidebar, a clock and BLANK / THEME / DESKTOP / OFFLINE badges
- **OBS badges** (optional): LIVE and REC, and an AUDIO / NO AUDIO / MUTED light
  for the OBS audio input carrying the mix. See [OBS](#obs)
- **Presentations:** slide notes, and slide images when OpenLP's thumbnails
  setting is on
- **Pictures at full size:** for Images and presentation slides it fetches a
  full-resolution screenshot of the main screen once per slide, instead of the
  tiny thumbnail OpenLP sends (88 px tall for Images). While the main screen is
  blanked it keeps the thumbnail rather than showing a black picture

## Install

1. In OpenLP, choose **Tools → Open Data Folder**.
2. In the folder that opens, open the **`stages`** folder. Create it if it
   isn't there yet.
3. Inside `stages`, **create a new folder** named `htmx-stage` and put this
   project's files **inside that folder**, not loose in `stages`. Each stage
   view lives in its own folder, and the folder's name is part of the URL.

When you're done, the folder should look like this:

```
stages/
└── htmx-stage/
    ├── stage.html
    ├── stage.js
    ├── stage.css
    └── htmx.min.js
```

<details>
<summary>Default data folder locations, or installing with git</summary>

These are where *Open Data Folder* goes unless you moved OpenLP's data location
in *Settings → Configure OpenLP → Advanced*:

| OS | Data folder |
|---|---|
| Windows | `%APPDATA%\openlp\data` |
| Linux | `~/.local/share/openlp` |
| macOS | `~/Library/Application Support/openlp/Data` |

To clone straight into place (Linux shown):

```sh
git clone https://github.com/henderb/openlp-stageview.git ~/.local/share/openlp/stages/htmx-stage
```

</details>

Don't put it in the `remotes` folder. That belongs to the official remote and
gets replaced when that updates.

You don't need to restart OpenLP. Open this URL on the stage display, keeping
the trailing slash:

```
http://<openlp-ip>:4316/stage/htmx-stage/
```

The folder name is the last part of the URL, so you can name the folder
anything. Just change the URL to match. (GitHub's *Download ZIP* unpacks to
`openlp-stageview-main`, which works too, at `/stage/openlp-stageview-main/`.)

**Getting "Not Found"?** `stage.html` is almost certainly in the wrong place.
For `/stage/htmx-stage/`, OpenLP opens exactly
`<data folder>/stages/htmx-stage/stage.html`. If the files are loose in
`stages/` or nested one folder too deep (e.g. `stages/htmx-stage/htmx-stage/`),
it can't find them.

### Updating

Copy the new files over the old ones in `stages/htmx-stage/`. That's all.
Every open stage display checks the files every 15 seconds and reloads itself
when they change, so you don't need to touch the Pi or TV. (Displays still
running a version older than this need one manual reload to pick it up.)

## URL options

Add them to the end of the URL and join them with `&`, like
`http://<openlp-ip>:4316/stage/htmx-stage/?sidebar=0&align=left&cursize=80`.

Common ones:

| To… | Add |
|---|---|
| hide the service order sidebar | `?sidebar=0` |
| move the divide up under short slides | `?float=1` |
| left-align slide text | `?align=left` |
| make slide text bigger/smaller | `?cursize=80&nextsize=60` (px) |
| make everything bigger/smaller | `?scale=1.3` |
| keep text clear of TV edges | `?safe=3` |

### Behaviour

| Option | Default | |
|---|---|---|
| `clock=12\|24` | OpenLP's setting | clock format |
| `align=left\|center\|right` | `center` | slide text alignment |
| `valign=top\|middle` | `top` | slide text at the top of its area, or centred vertically |
| `plain=1` | off | plain lyrics, without OpenLP's formatting HTML |
| `colors=0` | on | drop formatting-tag colours. By default they're kept, but colours too dark for a black stage (`{b}` black, `{bl}` blue, `{pp}` purple) are lightened |
| `poll=1` | off | never use the websocket, always poll |
| `obs=HOST[:PORT]` | off | show OBS LIVE / REC badges. `obs=1` = OBS on the OpenLP PC. See [OBS](#obs) |
| `obspass=PW` | none | OBS WebSocket server password |
| `obsaudio=NAME` | none | OBS audio input to watch for signal / mute |
| `obshold=S` | `10` | seconds a signal counts as recent |
| `obsdb=N` | `-50` | level in dBFS that counts as signal |
| `bigimg=0` | on | picture slides show OpenLP's small thumbnail only, without fetching a full-size screenshot of the main screen |
| `watch=S` | `15` | check every S seconds for updated stage files on the OpenLP computer and reload when they change. `0` = off |
| `reload=H` | `12` | reload every H hours to free memory on long-running players. It waits until the slide hasn't changed for a minute and only reloads if OpenLP answers. `0` = never |
| `htmx=0\|1` | auto | force the plain-XHR path / force htmx |
| `debug=1` | off | yellow readout at the bottom: version, the options the page actually received, and the text sizes in use |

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
| `float=1` | off | the divide sits just under the current slide's text, and the next slide gets the rest. A tall verse pushes it down instead of shrinking: current text only shrinks if it's too wide (a word that can't wrap). `split` then only applies to picture slides |
| `notes` | `20` % | presentation notes band, `0` hides it |
| `notessize` | `22` px | notes text |
| `cursize` | 6.5% of screen height (70px at 1080p) | current-slide text size, the same on every slide |
| `nextsize` | 5.5% of screen height (59px at 1080p) | next-slide and "Next:" text size |
| `fit=1` | off | old behaviour: grow/shrink each slide to fill its area instead of a fixed size |
| `curmax` / `nextmax` | `30` / `45` % | with `fit=1` only: largest text, as % of its area's height |

A **current** slide too long to fit at `cursize` shrinks just enough to fit, so
the lyrics being sung are never cut off. With `float=1` it doesn't shrink for height:
the divide moves down instead, and it only shrinks if it's too wide. A **next** slide always stays at
`nextsize`: if it's too long, it runs off the bottom of the screen. Every other
slide stays at exactly the size you set.

**Sizes not changing?** Add `&debug=1` and check the yellow readout.

- **Your option isn't listed:** the URL is wrong. Options go after the trailing
  `/` and are joined with `&`.
- **It says "picture slide":** text sizes don't apply to picture slides.
  Put a song live to test.
- **It says "shrunk to … to fit":** that current slide is too long for the size
  you asked for. ("runs off the bottom" means the same for a next slide.)
- **There's no readout at all:** the old `stage.js` is still in the folder.

## OBS

The stage view can show whether OBS is streaming (**LIVE**) and recording
(**REC**), and whether the stream is getting sound. It talks to OBS's built-in
WebSocket server (OBS 28 or newer) directly, so no extra software is needed.

1. In OBS, choose **Tools → WebSocket Server Settings**, tick **Enable
   WebSocket server**, and note the port (4455) and password. **Show Connect
   Info** shows the PC's IP address.
2. Add to the stage URL: `obs=` and the OBS PC's IP address (or `obs=1` if OBS
   runs on the OpenLP PC), `obspass=` and the password, and `obsaudio=` and the
   name of the audio input carrying your mix, exactly as OBS's Audio Mixer
   shows it. Spaces in the name are written `%20`:

```
http://192.168.1.50:4316/stage/htmx-stage/?obs=192.168.1.60&obspass=PASSWORD&obsaudio=Mic/Aux
```

| Badge | Means |
|---|---|
| **LIVE** (red) | streaming. Amber `LIVE…` while starting or reconnecting |
| **REC** (red) | recording. Amber `REC PAUSED` when paused |
| **AUDIO** (green) | that input has had signal in the last 10 seconds |
| **NO AUDIO** | no signal for 10 seconds. Grey normally, amber while live or recording |
| **MUTED** (red) | that input is muted in OBS |
| **AUDIO?** (amber) | OBS has no input with that name. `debug=1` lists the names it has |
| **OBS?** (grey) | can't reach OBS (not running, wrong address, or WebSocket server off). It keeps retrying |
| **OBS PASSWORD?** (amber) | OBS rejected the password |

The password sits in the URL, so anyone who can see the player's settings can
see it. On a church LAN that's usually fine. You can also turn off
authentication in OBS's WebSocket settings and leave out `obspass`.

**The mixing desk:** it only hears what reaches OBS. A channel muted on the desk
shows up as NO AUDIO, not MUTED, and with a single mix input it can't tell the
pastor's mic from the band. Reading the Soundcraft Si Expression directly isn't
supported: its MIDI only sends program changes, and its HiQnet network protocol
(what ViSi Remote uses) has no published way to read channel meters, names or
mutes.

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
