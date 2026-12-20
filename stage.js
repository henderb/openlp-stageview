/*
 * OpenLP stage view: htmx + plain ES5, built to run unattended on signage
 * players (Yodeck / Raspberry Pi) and smart-TV browsers.
 *
 * htmx fetches the OpenLP v2 JSON endpoints; two small htmx extensions turn the
 * JSON into HTML (transformResponse). OpenLP's websocket (port from
 * /api/v2/core/system, normally 4317) tells us *when* to re-fetch. If the
 * websocket can't be used, it falls back to polling. Where htmx can't run
 * (old TV browsers; see the loader in stage.html) a plain XMLHttpRequest path
 * renders the same HTML.
 *
 * Deliberately ES5 only (no let/const/arrow functions/fetch/Promise/classList).
 *
 * URL options (e.g. /stage/htmx-stage/?clock=12&safe=3&sidebar=30):
 *
 *   Behaviour
 *   clock=12|24   force clock format (default: OpenLP's "12 hour" remote setting)
 *   plain=1       show plain lyrics instead of OpenLP's formatted HTML
 *   colors=0      drop formatting-tag colours ({r}, {bl}, ...) and use stage colours.
 *                 By default they're kept, but too-dark ones ({b} black, {bl} blue,
 *                 {pp} purple) are lightened so they can't vanish on the black stage.
 *   align=left|center|right   text alignment of the slide areas (center)
 *   valign=top|middle  vertical position of slide text in its area (top)
 *   poll=1        never use the websocket, always poll
 *   reload=H      reload the page every H hours to shed memory on long-running
 *                 players (default 12, 0 = never). Waits for a quiet moment and
 *                 only reloads if OpenLP is reachable.
 *   htmx=0|1      force the plain-XHR path / force htmx (see stage.html)
 *   watch=S       check every S seconds whether stage.html/.js/.css changed on the
 *                 OpenLP computer, and reload when they have (default 15, 0 = off).
 *                 So copying in new files updates every display by itself.
 *   bigimg=0      picture slides (Images, presentations) show OpenLP's small
 *                 thumbnail only. By default the thumbnail is swapped for a
 *                 full-size screenshot of the main screen, fetched once per slide.
 *   obs=HOST[:PORT]  show OBS LIVE / REC badges from OBS's websocket server
 *                 (Tools > WebSocket Server Settings in OBS 28+; port 4455).
 *                 obs=1 means OBS runs on the OpenLP computer.
 *   obspass=PW    that server's password (or turn authentication off in OBS)
 *   obsaudio=NAME an OBS audio input (as named in OBS's mixer) to watch: shows
 *                 AUDIO while it has signal, MUTED when muted in OBS, NO AUDIO
 *                 after obshold seconds of silence (amber while live/recording)
 *   obshold=S     how long a signal counts as recent (10)
 *   obsdb=N       level in dBFS that counts as signal (-50)
 *   debug=1       show a small readout: version, the options the page actually
 *                 received, the text sizes in use, and the connection mode
 *
 *   Sizes (defaults in brackets; px values are multiplied by scale)
 *   scale=N       multiply every px size below (1). Try 0.7 on 720p, 1.5 on big TVs
 *   safe=N        keep N% clear at every edge for TV overscan (0)
 *   header=PX     header bar height (56); clock and title follow it
 *   clocksize=PX  clock text (36)
 *   titlesize=PX  item title text (26)
 *   sidebar=N     service sidebar width in % (24); 0 hides it (service=0 too)
 *   servicesize=PX service list text (20)
 *   labelsize=PX  "NEXT" / "SERVICE" labels (18)
 *   split=N       % of the slide area for the current slide (58); next gets the rest
 *   float=1       put the divide just under the current slide's text, giving the
 *                 next slide the rest. A tall verse pushes it down rather than
 *                 shrinking; current text only shrinks if it's too wide (a word
 *                 that can't wrap). split then only applies to picture slides.
 *                 (next is kept big so it's readable if the slide change is late)
 *   notes=N       % of the slide area for presentation notes (20); 0 hides them
 *   notessize=PX  notes text (22)
 *   cursize=PX    current-slide text size (6.5% of screen height, e.g. 70px at 1080p)
 *   nextsize=PX   next-slide and "Next:" text size (5.5% of screen height, e.g. 59px at 1080p)
 *                 Every slide uses the same size. A current slide too long to fit
 *                 shrinks just enough (never grows) rather than being cut off; a
 *                 next slide too long to fit keeps its size and runs off the bottom.
 *   fit=1         old behaviour: grow/shrink each slide to fill its area, capped by
 *   curmax=N      largest current-slide text, as % of its area's height (30)
 *   nextmax=N     largest next-slide text, as % of its area's height (45)
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------- options

  var opts = (function () {
    var out = {};
    // Split on "&" and also on a stray second "?" (?a=1?b=2), an easy slip when
    // typing a URL into a signage player.
    var q = window.location.search.replace(/^\?/, '').split(/[&?]/);
    for (var i = 0; i < q.length; i++) {
      if (!q[i]) { continue; }
      var kv = q[i].split('=');
      out[decodeURIComponent(kv[0])] = kv.length > 1 ? decodeURIComponent(kv[1]) : '1';
    }
    return out;
  })();

  function num(v, dflt) { var n = parseFloat(v); return isNaN(n) ? dflt : n; }
  function has(k) { return opts[k] != null && !isNaN(parseFloat(opts[k])); }

  var FIT_GROW = opts.fit === '1';
  var VALIGN_MIDDLE = opts.valign === 'middle';
  var FLOAT = opts.float === '1';
  var BIG_IMG = opts.bigimg !== '0';
  var FIT_MAX = { cur: num(opts.curmax, 30) / 100, next: num(opts.nextmax, 45) / 100 };

  /** Fixed slide text sizes in px: given in the URL, or a share of the screen height. */
  function textSize(role) {
    var s = num(opts.scale, 1);
    var h = window.innerHeight || document.documentElement.clientHeight || 720;
    if (role === 'cur') { return Math.round(has('cursize') ? num(opts.cursize, 0) * s : h * 0.065 * s); }
    return Math.round(has('nextsize') ? num(opts.nextsize, 0) * s : h * 0.055 * s);
  }

  /**
   * Turn the size options into CSS. Only options that were given (or scale)
   * produce rules, so stage.css defaults and its portrait rules stay in force
   * otherwise. Generated in JS because old TV browsers lack CSS variables.
   */
  function applySizes() {
    var s = num(opts.scale, 1), scaled = s !== 1, css = '';
    function px(v) { return Math.round(v * s) + 'px'; }

    var header = num(opts.header, 56);
    if (scaled || has('header')) {
      css += '#header{height:' + px(header) + ';line-height:' + px(header) + '}' +
        '#main,#sidebar{top:' + px(header) + '}' +
        '#screen-flag,.badge{line-height:' + px(header * 0.54) + ';font-size:' + px(header * 0.32) + '}';
    }
    if (scaled || has('header') || has('clocksize')) {
      css += '#clock{font-size:' + px(num(opts.clocksize, header * 36 / 56)) + '}';
    }
    if (scaled || has('header') || has('titlesize')) {
      css += '#title{font-size:' + px(num(opts.titlesize, header * 26 / 56)) + '}';
    }

    if (scaled || has('labelsize')) {
      var lab = num(opts.labelsize, 18), labH = lab * 40 / 18;
      css += '.label,#sidebar .heading{font-size:' + px(lab) + ';height:' + px(labH) + ';line-height:' + px(labH) + '}' +
        '.label .tag{font-size:' + px(lab * 15 / 18) + '}' +
        '.nxt .box{top:' + px(labH) + '}.nxt-item .box{top:12px}' +
        '#service{top:' + px(labH) + '}';
    }
    if (scaled || has('servicesize')) {
      css += '#service li{font-size:' + px(num(opts.servicesize, 20)) + '}';
    }
    if (scaled || has('notessize')) {
      css += '.notes{font-size:' + px(num(opts.notessize, 22)) + '}';
    }

    if (opts.service === '0' || (has('sidebar') && num(opts.sidebar, 24) <= 0)) {
      addClass(document.body, 'no-service');
    } else if (has('sidebar')) {
      var w = Math.min(num(opts.sidebar, 24), 80);
      css += '#main{right:' + w + '%}#sidebar{width:' + w + '%}';
    }

    if (has('split') || has('notes')) {
      var split = Math.max(10, Math.min(num(opts.split, 58), 95));
      var notesPct = Math.max(0, Math.min(num(opts.notes, 20), 60));
      var curWithNotes = Math.round((100 - notesPct) * split) / 100;
      css += '.cur{height:' + split + '%}.nxt{top:' + split + '%}' +
        '.has-notes .cur{height:' + curWithNotes + '%}' +
        '.has-notes .nxt{top:' + curWithNotes + '%;bottom:' + notesPct + '%}' +
        '.notes{height:' + notesPct + '%}';
    }

    if (opts.align === 'left' || opts.align === 'right' || opts.align === 'center') {
      css += '.box{text-align:' + opts.align + '}';
    }
    if (opts.colors === '0') {
      css += '.fit *{color:inherit !important;-webkit-text-fill-color:inherit !important}';
    }

    if (!css) { return; }
    var el = document.createElement('style');
    el.type = 'text/css';
    if (el.styleSheet) { el.styleSheet.cssText = css; } else { el.appendChild(document.createTextNode(css)); }
    document.getElementsByTagName('head')[0].appendChild(el);
  }

  var POLL_MS = 1000;           // slide poll interval when no websocket
  var SERVICE_POLL_EVERY = 5;   // poll the service list every Nth slide poll
  var HEARTBEAT_MS = 30000;     // safety re-fetch while on websocket (TVs drop sockets silently)
  var WS_FAILS_BEFORE_POLL = 2; // websocket failures before polling kicks in
  var WS_RETRY_MAX_MS = 30000;
  var OFFLINE_AFTER_MS = 5000;  // show OFFLINE once OpenLP has been unreachable this long
  var RELOAD_MS = num(opts.reload, 12) * 3600000;
  var RELOAD_QUIET_MS = 60000;  // only reload when the slide hasn't changed for this long
  var WATCH_MS = num(opts.watch, 15) * 1000; // how often to check for updated stage files
  var BIG_IMG_REFETCH_MS = 1000; // one delayed re-fetch in case OpenLP was still rendering the slide

  function now() { return new Date().getTime(); }

  var state = {
    twelve: opts.clock === '12' ? true : (opts.clock === '24' ? false : null),
    item: null,        // last live-items payload
    service: null,     // last service/items payload
    lastRaw: {},       // element id -> last JSON text, to skip no-op swaps
    httpOk: true,
    failingSince: 0,   // when HTTP requests started failing (0 = they aren't)
    wsOpen: false,
    polling: false,
    screen: '',        // BLANK / THEME / DESKTOP from the websocket state
    picKey: '',        // item id + slide index when the live slide is a picture
    skew: 0,           // ms to add to the local clock (from OpenLP's Date header)
    lastChange: now(),
    bootedAt: now()
  };

  // ---------------------------------------------------------------- helpers

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function setText(id, text) {
    var el = $(id);
    if (!el) { return; }
    if ('textContent' in el) { el.textContent = text; } else { el.innerText = text; }
  }

  function setHtml(id, html) {
    var el = $(id);
    if (el && el.innerHTML !== html) { el.innerHTML = html; }
  }

  function hasClass(el, c) { return (' ' + el.className + ' ').indexOf(' ' + c + ' ') > -1; }
  function addClass(el, c) { if (!hasClass(el, c)) { el.className = (el.className + ' ' + c).replace(/^\s+/, ''); } }

  function parse(text) {
    try { return JSON.parse(text); } catch (e) { return null; }
  }

  /** Add a unique query param so TV/IE browsers can't serve a cached GET. */
  function bust(url) {
    return url + (url.indexOf('?') > -1 ? '&' : '?') + '_=' + now();
  }

  /**
   * Signage players on a church LAN often have no internet, hence no NTP, so
   * their clock drifts. OpenLP's HTTP Date header is the PC's clock; use it
   * when the two disagree by more than a minute and a half.
   */
  function noteServerTime(xhr) {
    var h = xhr && xhr.getResponseHeader && xhr.getResponseHeader('Date');
    if (!h) { return; }
    var t = new Date(h).getTime();
    if (isNaN(t)) { return; }
    var diff = t - now();
    state.skew = Math.abs(diff) > 90000 ? diff : 0;
  }

  function noteHttp(ok) {
    if (ok) {
      state.httpOk = true;
      state.failingSince = 0;
    } else {
      state.httpOk = false;
      if (!state.failingSince) { state.failingSince = now(); }
    }
    updateConn();
  }

  function get(url, ok, fail) {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', bust(url), true);
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) { return; }
      if (xhr.status >= 200 && xhr.status < 300) {
        noteServerTime(xhr);
        ok(xhr.responseText);
      } else if (fail) {
        fail(xhr.status);
      }
    };
    try { xhr.send(null); } catch (e) { if (fail) { fail(0); } }
  }

  // --------------------------------------------------------------- rendering

  function slideBody(slide) {
    if (opts.plain === '1' || !slide.html) {
      return esc(slide.text || slide.title || '').replace(/\r?\n/g, '<br>');
    }
    return slide.html; // OpenLP's rendered lyrics (formatting tags, <br>)
  }

  function slideLabel(slide) {
    // Text slides carry verse tags like "V1"/"C1"; others carry a slide number.
    return slide && slide.tag != null ? String(slide.tag) : '';
  }

  var VERSE_ORDER_MAX = 14; // chips shown before the strip windows around the live one

  /**
   * Verse order chips for the header, like OpenLP 2.x: one chip per run of
   * slides sharing a tag (a verse split over two slides is one "V1"; a chorus
   * sung three times is three "C1"s), with the live slide's chip highlighted.
   * Long items (e.g. 40-slide presentations) show a window around the live one.
   */
  function verseOrderHtml(slides, idx) {
    var groups = [], active = 0, i, label;
    for (i = 0; i < slides.length; i++) {
      label = slideLabel(slides[i]);
      if (i === 0 || label !== slideLabel(slides[i - 1])) { groups.push(label); }
      if (i === idx) { active = groups.length - 1; }
    }
    var start = 0, end = groups.length;
    if (end > VERSE_ORDER_MAX) {
      start = Math.max(0, Math.min(active - 4, groups.length - VERSE_ORDER_MAX));
      end = start + VERSE_ORDER_MAX;
    }
    var h = start > 0 ? '<span class="vo more">&hellip;</span>' : '';
    for (i = start; i < end; i++) {
      h += '<span class="vo' + (i === active ? ' active' : '') + '">' + esc(groups[i]) + '</span>';
    }
    return h + (end < groups.length ? '<span class="vo more">&hellip;</span>' : '');
  }

  /**
   * What follows the live item, shown under its last slide the way OpenLP 2.x
   * stage views did: "Next: <title>", "End of service", or '' when the live
   * item isn't in the service (e.g. sent live straight from the library).
   */
  function nextItemHint() {
    var list = state.service, item = state.item;
    if (!list || !list.length || !item) { return ''; }
    for (var i = 0; i < list.length; i++) {
      if ((item.id && list[i].id === item.id) || (!item.id && list[i].selected)) {
        return list[i + 1] ? 'Next: ' + list[i + 1].title : 'End of service';
      }
    }
    return '';
  }

  function renderSlides(data) {
    var prevId = state.item && state.item.id;
    state.item = data;
    if ((data && data.id) !== prevId) {
      // Live item changed: the sidebar highlight is stale, refresh it now.
      window.setTimeout(function () { refresh('service'); }, 0);
    }
    var slides = data && data.slides;
    if (!slides || !slides.length) {
      setText('item-title', '');
      setHtml('verse-order', '');
      return '<div class="empty">Nothing is live</div>';
    }

    var idx = 0;
    for (var i = 0; i < slides.length; i++) {
      if (slides[i].selected) { idx = i; break; }
    }
    var cur = slides[idx];
    var nxt = slides[idx + 1];
    state.picKey = cur.img ? (data.id || data.title || '') + '|' + idx : '';

    setText('item-title', data.title || '');
    setHtml('verse-order', verseOrderHtml(slides, idx));

    var notes = opts.notes !== '0' && cur.slide_notes ? cur.slide_notes : '';
    var h = '<div class="layout' + (notes ? ' has-notes' : '') + '">';

    // current slide
    h += '<div class="cur">';
    if (cur.img) {
      h += '<div class="box img-box"><img id="cur-img" src="' + esc(cur.img) + '" alt=""></div>';
    } else {
      h += '<div class="box" data-size="cur"><div class="fit">' + slideBody(cur) + '</div></div>';
    }
    h += '</div>';

    if (nxt) {
      // next slide, with a small label + verse tag above it
      h += '<div class="nxt"><div class="label">Next<span class="tag">' + esc(slideLabel(nxt)) + '</span></div>' +
        '<div class="box" data-size="next"><div class="fit">' +
        (nxt.img && !nxt.text ? esc(nxt.title || '') : slideBody(nxt)) +
        '</div></div></div>';
    } else {
      // last slide of the item: "Next: <title>" fills the space below, no label
      h += '<div class="nxt nxt-item"><div class="box" data-size="next"><div class="fit">' +
        '<span id="next-item-hint" class="next-item">' + esc(nextItemHint()) + '</span>' +
        '</div></div></div>';
    }

    if (notes) {
      h += '<div class="notes">' + esc(notes).replace(/\r?\n/g, '<br>') + '</div>';
    }
    return h + '</div>';
  }

  function renderService(list) {
    state.service = list;
    if (!list || !list.length) { return '<li class="done">No service loaded</li>'; }
    // OpenLP's own "selected" flag is authoritative; matching the live item id
    // is only a fallback (that id may be from a live-items reply older than this list).
    var curIdx = -1, i;
    var liveId = state.item && state.item.id;
    for (i = 0; i < list.length; i++) {
      if (list[i].selected) { curIdx = i; break; }
    }
    for (i = 0; curIdx < 0 && liveId && i < list.length; i++) {
      if (list[i].id === liveId) { curIdx = i; }
    }
    var h = '';
    for (i = 0; i < list.length; i++) {
      var cls = i === curIdx ? 'current' : (curIdx > -1 && i < curIdx ? 'done' : (i === curIdx + 1 && curIdx > -1 ? 'upnext' : ''));
      h += '<li' + (cls ? ' class="' + cls + '"' : '') + '><span class="num">' + (i + 1) + '</span>' +
        esc(list[i].title) + '</li>';
    }
    return h;
  }

  // ------------------------------------------------------- full-size pictures

  /**
   * Picture slides only carry a small thumbnail in the slide data (88px tall for
   * Images, 360px for presentations). OpenLP's /api/v2/core/live-image returns a
   * full-size JPEG screenshot of the main screen, so fetch that once per slide
   * and swap it in. Skipped while the main screen is blanked / showing the theme
   * / desktop, because the screenshot would be of that: the thumbnail stays until
   * the screen is shown again. Only the latest screenshot is kept.
   */
  var big = { key: '', src: '', want: '', refetched: '', timer: null };

  function clearBigTimer() {
    if (big.timer) { window.clearTimeout(big.timer); big.timer = null; }
  }

  function showBigImage() {
    var img = $('cur-img');
    if (img && big.key && big.key === state.picKey && img.src !== big.src) { img.src = big.src; }
  }

  function fetchBigImage(key, isRefetch) {
    big.want = key;
    get('/api/v2/core/live-image', function (raw) {
      if (big.want === key) { big.want = ''; }
      var d = parse(raw);
      // Drop it if the slide moved on or the screen was hidden meanwhile.
      if (!d || !d.binary_image || state.picKey !== key || state.screen) { return; }
      big.key = key;
      big.src = d.binary_image;
      showBigImage();
      if (isRefetch) {
        big.refetched = key;
      } else if (big.refetched !== key) {
        clearBigTimer();
        big.timer = window.setTimeout(function () {
          big.timer = null;
          if (!BIG_IMG || state.picKey !== key || state.screen || big.want === key || big.refetched === key) { return; }
          fetchBigImage(key, true);
        }, BIG_IMG_REFETCH_MS);
      }
    }, function () { if (big.want === key) { big.want = ''; } });
  }

  function loadBigImage() {
    var key = state.picKey;
    if (!BIG_IMG || !key) { clearBigTimer(); return; }
    if (big.key === key) { showBigImage(); return; }
    if (state.screen || big.want === key) { return; }
    clearBigTimer();
    fetchBigImage(key, false);
  }

  // ------------------------------------------------------- post-render work

  /**
   * Size a slide's text; it sits at the top of its area (valign=middle centres
   * it vertically instead). By default every slide gets
   * the same fixed size:
   *  - current slide: one too long to fit is shrunk just enough, so the lyrics
   *    being sung are never cut off;
   *  - next slide: never shrunk. If it's too long it starts at the top and runs
   *    off the bottom; the first lines are what matter for a late slide change.
   * With fit=1 both instead grow/shrink to fill their area.
   */
  function fitBox(box) {
    var inner = box.firstChild;
    if (!inner || inner.nodeType !== 1 || !hasClass(inner, 'fit')) { return; }
    var H = box.clientHeight, W = box.clientWidth;
    if (!H || !W) { return; }
    var role = box.getAttribute('data-size') === 'cur' ? 'cur' : 'next';
    // float=1: a tall current verse pushes the divide down instead of shrinking,
    // so only text too wide for the screen (a word that can't wrap) shrinks.
    var widthOnly = FLOAT && !FIT_GROW && role === 'cur';
    var fits = function () { return (widthOnly || inner.offsetHeight <= H) && inner.scrollWidth <= W; };
    var lo = 10, hi;
    inner.style.marginTop = '0px';
    // break-word would split a long word mid-word instead of letting it count as too wide
    inner.style.wordWrap = inner.style.overflowWrap = widthOnly ? 'normal' : '';
    if (!FIT_GROW && role === 'next') {
      inner.style.fontSize = Math.max(lo, textSize(role)) + 'px';
      inner.style.marginTop = (VALIGN_MIDDLE ? Math.max(0, Math.floor((H - inner.offsetHeight) / 2)) + 'px' : '0px');
      return;
    }
    if (FIT_GROW) {
      hi = Math.max(lo, Math.floor(H * FIT_MAX[role]));
    } else {
      hi = Math.max(lo, textSize(role));
      inner.style.fontSize = hi + 'px';
      if (fits()) { lo = hi; } // fits: done
    }
    // binary search for the largest size that fits (~8 layouts; cheap on a Pi)
    while (hi - lo > 1) {
      var mid = Math.floor((lo + hi) / 2);
      inner.style.fontSize = mid + 'px';
      if (fits()) { lo = mid; } else { hi = mid; }
    }
    inner.style.fontSize = hi + 'px';
    if (!fits()) { inner.style.fontSize = lo + 'px'; }
    inner.style.marginTop = (VALIGN_MIDDLE ? Math.max(0, Math.floor((H - inner.offsetHeight) / 2)) + 'px' : '0px');
  }

  /**
   * OpenLP formatting tags put colours inline (e.g. {b} is
   * -webkit-text-fill-color:black). The stage is black, so lift any colour too
   * dark to read: near-black falls back to the stage colour, other dark ones
   * (blue, purple) are mixed with white so the "this part is blue" meaning stays.
   */
  var COLOR_PROPS = [['color', 'color'], ['webkitTextFillColor', '-webkit-text-fill-color']];

  function parseRgb(s) {
    var m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/.exec(s || '');
    return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null;
  }

  function luminance(c) {
    function ch(v) { v = v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
  }

  function liftDarkText(root) {
    if (opts.colors === '0' || !window.getComputedStyle) { return; }
    var els = root.getElementsByTagName('*');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (!el.getAttribute('style') && !el.getAttribute('color')) { continue; }
      try {
        var cs = window.getComputedStyle(el, null);
        for (var p = 0; p < COLOR_PROPS.length; p++) {
          var c = parseRgb(cs.getPropertyValue(COLOR_PROPS[p][1]));
          if (!c || c[3] === 0) { continue; }
          var L = luminance(c);
          if (L < 0.02) {
            el.style[COLOR_PROPS[p][0]] = 'inherit';
          } else if (L < 0.2) {
            el.style[COLOR_PROPS[p][0]] = 'rgb(' + Math.round((c[0] + 255) / 2) + ',' +
              Math.round((c[1] + 255) / 2) + ',' + Math.round((c[2] + 255) / 2) + ')';
          }
        }
      } catch (e) { /* leave it as OpenLP sent it */ }
    }
  }

  /** First direct child <div> of el carrying class c. */
  function childWithClass(el, c) {
    for (var n = el && el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 1 && hasClass(n, c)) { return n; }
    }
    return null;
  }

  /**
   * float=1: put the divide just under the current slide's text, giving the
   * next slide the rest. A short slide moves it up; a tall verse pushes it down
   * (current text isn't shrunk for height in float mode), as far as the bottom
   * of the slide area. The CSS split only matters for picture slides.
   */
  var FLOAT_GAP = 16; // px between the current text and the divide

  function floatDivide(layout, curBox) {
    var curEl = childWithClass(layout, 'cur'), nxtEl = childWithClass(layout, 'nxt');
    var inner = curBox.firstChild;
    if (!curEl || !nxtEl || !inner) { return; }
    inner.style.marginTop = '0px'; // float implies top-aligned current text
    var used = curBox.offsetTop + inner.offsetHeight + FLOAT_GAP;
    var lowest = nxtEl.offsetTop + nxtEl.offsetHeight; // bottom of the next area (above any notes)
    used = Math.min(used, lowest);
    curEl.style.height = used + 'px';
    nxtEl.style.top = used + 'px';
  }

  function fitAll() {
    var root = $('slides');
    if (!root) { return; }
    var layout = childWithClass(root, 'layout');
    var divs = root.getElementsByTagName('div'), boxes = [], curBox = null, i;
    for (i = 0; i < divs.length; i++) {
      if (!hasClass(divs[i], 'box')) { continue; }
      if (divs[i].getAttribute('data-size') === 'cur') { curBox = divs[i]; } else { boxes.push(divs[i]); }
    }
    if (FLOAT && layout) {
      // back to the CSS split before measuring (resize / re-fit)
      var c = childWithClass(layout, 'cur'), n = childWithClass(layout, 'nxt');
      if (c) { c.style.height = ''; }
      if (n) { n.style.top = ''; }
    }
    if (curBox) { fitBox(curBox); }
    if (FLOAT && layout && curBox) { floatDivide(layout, curBox); }
    for (i = 0; i < boxes.length; i++) { fitBox(boxes[i]); } // next text fits the area it ends up with
    updateDebug();
  }

  // ------------------------------------------------------------------ debug

  var VERSION = '11';

  /** ?debug=1: what the page actually received and is doing, for troubleshooting on a TV. */
  function updateDebug() {
    if (opts.debug !== '1') { return; }
    var el = $('debug');
    if (!el) {
      el = document.createElement('div');
      el.id = 'debug';
      el.style.cssText = 'position:absolute;left:0;bottom:0;z-index:9;max-width:100%;padding:4px 8px;' +
        'background:#ff0;color:#000;font:14px/1.3 monospace;white-space:pre-wrap;word-wrap:break-word';
      document.body.appendChild(el);
    }
    var given = [], k;
    for (k in opts) { if (opts.hasOwnProperty(k)) { given.push(k + '=' + opts[k]); } }
    var used = function (role) {
      var f = document.querySelector ? document.querySelector('[data-size="' + role + '"] .fit') : null;
      var target = FIT_GROW ? 'fill' : textSize(role) + 'px';
      if (!f) { return target + ' (no text slide showing)'; }
      var actual = f.style.fontSize;
      if (!FIT_GROW && role === 'next' && f.parentNode && f.offsetHeight > f.parentNode.clientHeight) {
        return target + ', runs off the bottom';
      }
      return target + (FIT_GROW || actual === target ? '' : ', shrunk to ' + actual + ' to fit');
    };
    var cur = state.item && state.item.slides;
    var t = 'stage.js v' + VERSION + ' | ' + (hasHtmx ? 'htmx' : 'plain XHR') + ' | ' +
      (state.wsOpen ? 'websocket' : (state.polling ? 'polling' : 'connecting')) + ' | screen ' +
      (window.innerWidth || 0) + 'x' + (window.innerHeight || 0) + '\n' +
      'options: ' + (given.length ? given.join(' ') : '(none)') + '\n' +
      'current text: ' + used('cur') + ' | next text: ' + used('next') +
      (state.picKey ? '\npicture slide: ' + (big.key === state.picKey ? 'full-size screenshot' :
        (!BIG_IMG ? 'thumbnail (bigimg=0)' : (state.screen ? 'thumbnail until the main screen is shown' :
        'thumbnail, fetching full size'))) : '') + obsDebug();
    setText('debug', t);
  }

  function updateNextItemHint() {
    var el = $('next-item-hint');
    if (!el) { return; }
    var t = nextItemHint();
    if ((el.textContent || el.innerText) !== t) {
      setText('next-item-hint', t);
      fitAll();
    }
  }

  function scrollServiceToCurrent() {
    var ol = $('service');
    if (!ol) { return; }
    var lis = ol.getElementsByTagName('li');
    for (var i = 0; i < lis.length; i++) {
      if (hasClass(lis[i], 'current')) {
        ol.scrollTop = Math.max(0, lis[i].offsetTop - Math.floor(ol.clientHeight / 4));
        return;
      }
    }
  }

  function afterRender(el) {
    if (el.id === 'slides') { state.lastChange = now(); liftDarkText(el); fitAll(); loadBigImage(); }
    if (el.id === 'service') { scrollServiceToCurrent(); updateNextItemHint(); }
  }

  var RENDERERS = { slides: renderSlides, service: renderService };

  // ------------------------------------------------------- htmx integration

  var hasHtmx = !!(window.htmx && window.htmx.defineExtension);

  if (hasHtmx) {
    htmx.defineExtension('openlp-slides', {
      transformResponse: function (text) { return renderSlides(parse(text)); }
    });
    htmx.defineExtension('openlp-service', {
      transformResponse: function (text) { return renderService(parse(text)); }
    });

    // Cache-buster on every GET (htmx appends GET parameters to the URL).
    document.body.addEventListener('htmx:configRequest', function (evt) {
      if (evt.target && RENDERERS[evt.target.id]) { evt.detail.parameters._ = now(); }
    });
    // Skip the swap entirely when OpenLP sent back exactly what we already show
    // (keeps polling flicker-free and cheap).
    document.body.addEventListener('htmx:beforeSwap', function (evt) {
      var el = evt.target, raw = evt.detail.xhr && evt.detail.xhr.responseText;
      if (!el || !RENDERERS[el.id] || evt.detail.isError) { return; }
      if (state.lastRaw[el.id] === raw) { evt.detail.shouldSwap = false; }
      state.lastRaw[el.id] = raw;
    });
    document.body.addEventListener('htmx:afterSettle', function (evt) {
      if (evt.target && RENDERERS[evt.target.id]) { afterRender(evt.target); }
    });
    document.body.addEventListener('htmx:afterRequest', function (evt) {
      if (evt.target && RENDERERS[evt.target.id]) {
        if (evt.detail.successful) { noteServerTime(evt.detail.xhr); }
        noteHttp(!!evt.detail.successful);
      }
    });
  }

  /** XHR path used where htmx isn't loaded; mirrors what htmx would do. */
  var inflight = {}, pending = {};
  function manualLoad(el) {
    var id = el.id;
    if (inflight[id]) { pending[id] = true; return; }
    inflight[id] = true;
    var done = function () {
      inflight[id] = false;
      if (pending[id]) { pending[id] = false; manualLoad(el); }
    };
    get(el.getAttribute('hx-get'), function (raw) {
      noteHttp(true);
      if (state.lastRaw[id] !== raw) {
        state.lastRaw[id] = raw;
        el.innerHTML = RENDERERS[id](parse(raw));
        afterRender(el);
      }
      done();
    }, function () {
      noteHttp(false);
      done();
    });
  }

  function refresh(id) {
    var el = $(id);
    if (!el) { return; }
    if (hasHtmx) { htmx.trigger(el, 'stage:refresh'); } else { manualLoad(el); }
  }

  function refreshAll() { refresh('slides'); refresh('service'); }

  // ------------------------------------------------------ live updates

  function updateConn() {
    var el = $('conn');
    if (el) {
      if (!state.httpOk) {
        el.className = 'conn-off'; el.title = 'Cannot reach OpenLP';
      } else if (state.wsOpen) {
        el.className = 'conn-ws'; el.title = 'Live (websocket)';
      } else if (state.polling) {
        el.className = 'conn-poll'; el.title = 'Live (polling)';
      } else {
        el.className = 'conn-off'; el.title = 'Connecting';
      }
    }
    // A small dot is easy to miss across a stage; say it in words.
    var offline = state.failingSince && now() - state.failingSince >= OFFLINE_AFTER_MS;
    setText('screen-flag', offline ? 'OFFLINE' : state.screen);
  }

  function applyState(s) {
    if (!s) { return; }
    if (opts.clock == null) { state.twelve = !!s.twelve; }
    state.screen = s.blank ? 'BLANK' : (s.theme ? 'THEME' : (s.display ? 'DESKTOP' : ''));
    updateConn();
    loadBigImage(); // screen shown again: the slide may still need its full-size picture
    tick();
  }

  var pollTimer = null, pollCount = 0;
  function startPolling() {
    if (pollTimer) { return; }
    state.polling = true; updateConn();
    pollTimer = window.setInterval(function () {
      pollCount++;
      refresh('slides');
      if (pollCount % SERVICE_POLL_EVERY === 0) { refresh('service'); }
    }, POLL_MS);
  }
  function stopPolling() {
    if (pollTimer) { window.clearInterval(pollTimer); pollTimer = null; }
    state.polling = false; updateConn();
  }

  var wsPort = 4317, wsFails = 0, wsRetryMs = 1000;

  /** UTF-8 bytes -> string without TextDecoder (missing on old TV browsers). */
  function utf8(buf) {
    var bytes = new Uint8Array(buf), s = '', CHUNK = 8192;
    for (var i = 0; i < bytes.length; i += CHUNK) {
      var part = bytes.subarray(i, i + CHUNK);
      try {
        s += String.fromCharCode.apply(null, part);
      } catch (e) { // very old engines refuse typed arrays in apply()
        for (var j = 0; j < part.length; j++) { s += String.fromCharCode(part[j]); }
      }
    }
    try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
  }

  /** OpenLP sends its JSON as a binary frame. cb(text) or cb(null) if unreadable. */
  function readWsData(data, cb) {
    if (typeof data === 'string') { cb(data); return; }
    if (window.ArrayBuffer && data instanceof ArrayBuffer) { cb(utf8(data)); return; }
    if (window.FileReader && window.Blob && data instanceof Blob) {
      var r = new FileReader();
      r.onload = function () { cb(r.result); };
      r.onerror = function () { cb(null); };
      r.readAsText(data);
      return;
    }
    cb(null);
  }

  function connectWs() {
    var ws, opened = false;
    try {
      var scheme = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
      ws = new WebSocket(scheme + window.location.hostname + ':' + wsPort);
      try { ws.binaryType = 'arraybuffer'; } catch (e) { /* keep Blob */ }
    } catch (e) {
      startPolling();
      return;
    }
    ws.onopen = function () {
      opened = true;
      wsFails = 0; wsRetryMs = 1000;
      state.wsOpen = true;
      stopPolling();
      refreshAll(); // catch up on anything missed while disconnected
    };
    ws.onmessage = function (evt) {
      readWsData(evt.data, function (text) {
        var msg = text && parse(text);
        if (msg) { applyState(msg.results || msg); }
        refreshAll(); // even if unreadable, a message means something changed
      });
    };
    ws.onclose = function () {
      state.wsOpen = false;
      if (opened) { refreshAll(); } // probe HTTP now: keeps content fresh, or flags OFFLINE quickly
      if (!opened) { wsFails++; }
      if (wsFails >= WS_FAILS_BEFORE_POLL) { startPolling(); }
      updateConn();
      window.setTimeout(connectWs, wsRetryMs);
      wsRetryMs = Math.min(wsRetryMs * 2, WS_RETRY_MAX_MS);
    };
    ws.onerror = function () { /* onclose follows and handles retry */ };
  }

  function startLive() {
    if (opts.poll === '1' || !window.WebSocket) { startPolling(); return; }
    get('/api/v2/core/system', function (raw) {
      var sys = parse(raw);
      if (sys && sys.websocket_port) { wsPort = sys.websocket_port; }
      connectWs();
    }, function () {
      connectWs(); // try the default port anyway
    });
  }

  // ------------------------------------------------------ unattended running

  /**
   * Long-running TV/Pi browsers leak memory (every slide image is a data URI).
   * Reload every RELOAD_MS, but only between slides and only if OpenLP answers,
   * so the screen is never swapped for a browser error page.
   */
  function maybeReload() {
    if (!(RELOAD_MS > 0)) { return; }
    var t = now();
    if (t - state.bootedAt < RELOAD_MS || t - state.lastChange < RELOAD_QUIET_MS) { return; }
    get(window.location.pathname, freshReload);
  }

  /**
   * Reload with a throwaway _r= parameter so even TV browsers that ignore
   * cache headers fetch stage.html again (stage.html then loads stage.js/.css
   * with their own cache-busters).
   */
  function freshReload() {
    var s = window.location.search.replace(/([?&])_r=\d*&?/, '$1').replace(/[?&]$/, '');
    window.location.replace(window.location.pathname + (s ? s + '&' : '?') + '_r=' + now());
  }

  /**
   * Watch the stage files on the OpenLP computer: when someone copies in a new
   * version, every display reloads itself. Each file's text is hashed; a change
   * must look the same on two checks a few seconds apart before reloading, so a
   * copy still in progress can't trigger a reload into half-written files.
   */
  var WATCH_FILES = ['stage.html', 'stage.js', 'stage.css'];
  var loadedSig = null, pendingSig = null;

  function hashText(s) {
    var h = 5381;
    for (var i = 0; i < s.length; i++) { h = ((h << 5) + h + s.charCodeAt(i)) | 0; }
    return s.length + ':' + h;
  }

  function filesSignature(cb) {
    var base = window.location.pathname.replace(/[^\/]*$/, '');
    var sigs = [], left = WATCH_FILES.length, failed = false;
    function one(i) {
      get(base + WATCH_FILES[i], function (text) {
        sigs[i] = hashText(text);
        if (--left === 0) { cb(failed ? null : sigs.join('|')); }
      }, function () {
        failed = true;
        if (--left === 0) { cb(null); }
      });
    }
    for (var i = 0; i < WATCH_FILES.length; i++) { one(i); }
  }

  function watchFiles() {
    filesSignature(function (sig) {
      if (!sig) { return; }                                 // OpenLP unreachable: try next time
      if (loadedSig === null) { loadedSig = sig; return; }  // first look = what we're running
      if (sig === loadedSig) { pendingSig = null; return; }
      if (sig === pendingSig) { freshReload(); return; }    // changed, and settled
      pendingSig = sig;
      window.setTimeout(watchFiles, 3000);                  // confirm shortly
    });
  }

  function onWake() {
    // TVs and players resuming from standby: don't wait for the next push.
    if (!document.hidden) { refreshAll(); fitAll(); }
  }

  // --------------------------------------------------------------------- OBS

  /**
   * OBS status badges (obs=HOST[:PORT]): LIVE / REC from OBS's built-in
   * websocket (obs-websocket 5, OBS 28+), and with obsaudio=NAME a light
   * showing whether that OBS audio input has had signal in the last obshold
   * seconds, or is muted in OBS. The browser talks to OBS directly.
   */
  var OBS_ON = !!opts.obs && opts.obs !== '0';
  var OBS_AUDIO = opts.obsaudio || '';
  var OBS_HOLD_MS = num(opts.obshold, 10) * 1000;
  var OBS_FLOOR = Math.pow(10, num(opts.obsdb, -50) / 20); // dBFS -> linear
  var obs = {
    ws: null, up: false, authFailed: false, fails: 0, lastMsg: 0, reqId: 0,
    stream: '', rec: '', recPaused: false,
    muted: false, found: null, lastSignal: 0, peak: 0, inputs: [], version: '',
    html: null
  };

  // SHA-256 of a binary string (one char per byte), returned as a binary
  // string. Needed for the OBS password: crypto.subtle only exists on https.
  var SHA_K = [];
  (function () {
    var n = 2, found = 0, i, prime;
    function frac(x) { return ((x - Math.floor(x)) * 4294967296) | 0; }
    while (found < 64) {
      prime = true;
      for (i = 2; i * i <= n; i++) { if (n % i === 0) { prime = false; break; } }
      if (prime) { SHA_K[found++] = frac(Math.pow(n, 1 / 3)); }
      n++;
    }
  })();

  function sha256(msg) {
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var len = msg.length, words = [], i, j, w = [], a, b, c, d, e, f, g, h, t1, t2, s0, s1, out = '';
    for (i = 0; i < len; i++) { words[i >> 2] |= (msg.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8); }
    words[len >> 2] |= 0x80 << (24 - (len % 4) * 8);
    var nWords = (((len + 8) >> 6) + 1) * 16;
    for (i = 0; i < nWords; i++) { words[i] = words[i] | 0; }
    words[nWords - 1] = len * 8;
    function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
    for (i = 0; i < nWords; i += 16) {
      for (j = 0; j < 64; j++) {
        if (j < 16) { w[j] = words[i + j]; } else {
          s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
          s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
          w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
        }
      }
      a = H[0]; b = H[1]; c = H[2]; d = H[3]; e = H[4]; f = H[5]; g = H[6]; h = H[7];
      for (j = 0; j < 64; j++) {
        t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[j] + w[j]) | 0;
        t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    for (i = 0; i < 8; i++) {
      out += String.fromCharCode((H[i] >>> 24) & 0xff, (H[i] >>> 16) & 0xff, (H[i] >>> 8) & 0xff, H[i] & 0xff);
    }
    return out;
  }

  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function base64(bin) {
    var out = '', i, n;
    for (i = 0; i < bin.length; i += 3) {
      n = (bin.charCodeAt(i) << 16) | ((bin.charCodeAt(i + 1) || 0) << 8) | (bin.charCodeAt(i + 2) || 0);
      out += B64.charAt(n >> 18) + B64.charAt((n >> 12) & 63) +
        (i + 1 < bin.length ? B64.charAt((n >> 6) & 63) : '=') + (i + 2 < bin.length ? B64.charAt(n & 63) : '=');
    }
    return out;
  }
  function utf8Bytes(s) { return unescape(encodeURIComponent(s)); }

  function obsAuth(password, salt, challenge) {
    var secret = base64(sha256(utf8Bytes(password + salt)));
    return base64(sha256(utf8Bytes(secret + challenge)));
  }

  function obsUrl() {
    var v = opts.obs === '1' ? window.location.hostname : opts.obs;
    if (/^wss?:\/\//.test(v)) { return v; }
    return 'ws://' + v + (/:\d+$/.test(v) ? '' : ':4455');
  }

  function obsSend(op, d) {
    try { obs.ws.send(JSON.stringify({ op: op, d: d })); } catch (e) { /* reconnect handles it */ }
  }
  function obsRequest(type, data) {
    obsSend(6, { requestType: type, requestId: 'r' + (++obs.reqId), requestData: data || {} });
  }

  function obsSync() {
    obsRequest('GetStreamStatus');
    obsRequest('GetRecordStatus');
    if (OBS_AUDIO) { obsRequest('GetInputMute', { inputName: OBS_AUDIO }); }
  }

  function outputState(active, st) {
    if (st === 'OBS_WEBSOCKET_OUTPUT_STARTING' || st === 'OBS_WEBSOCKET_OUTPUT_RECONNECTING') { return 'wait'; }
    if (st === 'OBS_WEBSOCKET_OUTPUT_STOPPING' || st === 'OBS_WEBSOCKET_OUTPUT_STOPPED') { return ''; }
    return active ? 'on' : '';
  }

  function onObsMessage(m) {
    var d = m.d || {}, ev, data, i, j, lv, peak;
    obs.lastMsg = now();
    if (m.op === 0) {                       // Hello
      var id = { rpcVersion: 1, eventSubscriptions: 1 | (1 << 3) | (1 << 6) | (OBS_AUDIO ? 1 << 16 : 0) };
      if (d.authentication) {
        id.authentication = obsAuth(opts.obspass || '', d.authentication.salt, d.authentication.challenge);
      }
      obs.version = d.obsWebSocketVersion || '';
      obsSend(1, id);
    } else if (m.op === 2) {                // Identified
      obs.up = true; obs.fails = 0; obs.authFailed = false;
      obsSync();
      obsRequest('GetInputList');
    } else if (m.op === 7) {                // RequestResponse
      data = d.responseData || {};
      var ok = d.requestStatus && d.requestStatus.result;
      if (d.requestType === 'GetStreamStatus' && ok) {
        obs.stream = data.outputReconnecting ? 'wait' : (data.outputActive ? 'on' : '');
      } else if (d.requestType === 'GetRecordStatus' && ok) {
        obs.rec = data.outputActive ? 'on' : ''; obs.recPaused = !!data.outputPaused;
      } else if (d.requestType === 'GetInputMute') {
        obs.found = !!ok; obs.muted = ok ? !!data.inputMuted : false;
      } else if (d.requestType === 'GetInputList' && ok) {
        obs.inputs = [];
        for (i = 0; i < (data.inputs || []).length; i++) { obs.inputs.push(data.inputs[i].inputName); }
      }
    } else if (m.op === 5) {                // Event
      ev = d.eventType; data = d.eventData || {};
      if (ev === 'StreamStateChanged') {
        obs.stream = outputState(data.outputActive, data.outputState);
      } else if (ev === 'RecordStateChanged') {
        obs.rec = outputState(data.outputActive, data.outputState);
        if (data.outputState === 'OBS_WEBSOCKET_OUTPUT_PAUSED') { obs.recPaused = true; obs.rec = 'on'; }
        if (data.outputState === 'OBS_WEBSOCKET_OUTPUT_RESUMED' || !obs.rec) { obs.recPaused = false; }
      } else if (ev === 'InputMuteStateChanged' && data.inputName === OBS_AUDIO) {
        obs.muted = !!data.inputMuted;
      } else if (ev === 'InputCreated' || ev === 'InputRemoved' || ev === 'InputNameChanged') {
        obsRequest('GetInputList');
        if (OBS_AUDIO) { obsRequest('GetInputMute', { inputName: OBS_AUDIO }); }
      } else if (ev === 'InputVolumeMeters') {
        peak = 0;
        for (i = 0; i < (data.inputs || []).length; i++) {
          if (data.inputs[i].inputName !== OBS_AUDIO) { continue; }
          lv = data.inputs[i].inputLevelsMul || [];
          for (j = 0; j < lv.length; j++) { if (lv[j] && lv[j][1] > peak) { peak = lv[j][1]; } }
        }
        obs.peak = peak;
        if (peak >= OBS_FLOOR) { obs.lastSignal = now(); }
      }
    }
    renderObs();
  }

  function badge(cls, text) { return '<span class="badge ' + cls + '">' + text + '</span>'; }

  function renderObs() {
    if (!OBS_ON) { return; }
    var h = '';
    if (obs.authFailed) {
      h = badge('b-warn', 'OBS PASSWORD?');
    } else if (!obs.up) {
      h = badge('b-off', 'OBS?');
    } else {
      if (obs.stream) { h += badge(obs.stream === 'on' ? 'b-live' : 'b-warn', obs.stream === 'on' ? 'LIVE' : 'LIVE&hellip;'); }
      if (obs.rec) { h += badge(obs.recPaused ? 'b-warn' : 'b-live', obs.recPaused ? 'REC PAUSED' : 'REC'); }
      if (OBS_AUDIO) {
        if (obs.found === false) {
          h += badge('b-warn', 'AUDIO?');
        } else if (obs.muted) {
          h += badge('b-live', 'MUTED');
        } else if (obs.lastSignal && now() - obs.lastSignal < OBS_HOLD_MS) {
          h += badge('b-ok', 'AUDIO');
        } else {
          // Silence only matters while it's going out: warn then, else just grey.
          h += badge(obs.stream || obs.rec ? 'b-warn' : 'b-off', 'NO AUDIO');
        }
      }
    }
    if (h !== obs.html) { obs.html = h; setHtml('obs', h); }
  }

  function connectObs() {
    if (!OBS_ON || !window.WebSocket) { return; }
    var ws;
    try { ws = new WebSocket(obsUrl()); } catch (e) { retryObs(); return; }
    obs.ws = ws;
    ws.onmessage = function (evt) {
      var m = typeof evt.data === 'string' ? parse(evt.data) : null;
      if (m) { onObsMessage(m); }
    };
    ws.onclose = function (evt) {
      if (obs.ws !== ws) { return; }
      obs.ws = null; obs.up = false;
      obs.authFailed = evt && evt.code === 4009;
      renderObs();
      retryObs();
    };
    ws.onerror = function () { /* onclose follows */ };
  }

  function retryObs() {
    obs.fails++;
    // OBS is often simply not running yet: keep trying, gently. A wrong
    // password won't fix itself, so wait longer.
    var wait = obs.authFailed ? 60000 : Math.min(30000, 2000 * obs.fails);
    window.setTimeout(connectObs, wait);
  }

  function obsHeartbeat() {
    if (!obs.ws || !obs.up) { return; }
    // TVs can drop sockets without closing them: if OBS has gone quiet, reconnect.
    if (now() - obs.lastMsg > 40000) { try { obs.ws.close(); } catch (e) { /* ignore */ } return; }
    obsSync();
  }

  function obsDebug() {
    if (!OBS_ON) { return ''; }
    var t = '\nOBS ' + obsUrl() + ': ' + (obs.up ? 'connected' + (obs.version ? ' (websocket ' + obs.version + ')' : '') :
      (obs.authFailed ? 'wrong or missing obspass' : 'not connected'));
    if (obs.up && OBS_AUDIO) {
      t += ' | audio "' + OBS_AUDIO + '": ' + (obs.found === false ? 'NOT FOUND' :
        (obs.muted ? 'muted' : (obs.peak > 0 ? Math.round(20 * Math.log(obs.peak) / Math.LN10) + ' dB' : 'silent')));
    }
    if (obs.up && (!OBS_AUDIO || obs.found === false)) { t += ' | OBS inputs: ' + obs.inputs.join(', '); }
    return t;
  }

  // ------------------------------------------------------------------- clock

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function tick() {
    var d = new Date(now() + state.skew), h = d.getHours(), m = pad(d.getMinutes()), t;
    if (state.twelve) {
      t = ((h % 12) || 12) + ':' + m + (h < 12 ? ' am' : ' pm');
    } else {
      t = pad(h) + ':' + m;
    }
    setText('clock', t);
  }

  // -------------------------------------------------------------------- boot

  function boot() {
    applySizes();
    var safe = num(opts.safe, 0), frame = $('frame');
    if (safe > 0 && frame) {
      frame.style.top = frame.style.bottom = frame.style.left = frame.style.right = safe + '%';
    }

    tick();
    window.setInterval(function () { tick(); updateConn(); renderObs(); updateDebug(); }, 1000);

    // Safety net: OpenLP's websocket is silent when idle, so a socket a TV
    // dropped without closing looks healthy. Re-fetch now and then (no redraw
    // if nothing changed).
    window.setInterval(function () { if (state.wsOpen) { refreshAll(); } }, HEARTBEAT_MS);
    window.setInterval(maybeReload, 30000);
    if (WATCH_MS > 0) {
      watchFiles();
      window.setInterval(watchFiles, WATCH_MS);
    }

    if (document.addEventListener) {
      document.addEventListener('visibilitychange', onWake, false);
      window.addEventListener('pageshow', onWake, false);
    }

    var resizeTimer = null;
    window.onresize = function () {
      if (resizeTimer) { window.clearTimeout(resizeTimer); }
      resizeTimer = window.setTimeout(fitAll, 150);
    };

    if (!hasHtmx) { refreshAll(); } // htmx's own "load" trigger covers the normal path
    startLive();
    if (OBS_ON) { renderObs(); connectObs(); window.setInterval(obsHeartbeat, 15000); }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
