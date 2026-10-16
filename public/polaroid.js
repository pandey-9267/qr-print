
/* polaroid.js — Polaroid frame + sheet editor */
(function () {
  if (typeof S === 'undefined' || typeof renderPreview !== 'function') return;

  // All dimensions are in mm.
  // These MUST match agent/frames.js.
  const FRAMES = {
    polaroid: {
      name: 'Polaroid',
      w: 88.47,
      h: 107.52,
      iw: 76.8,
      ih: 78.94,
      x: 5.835,
      y: 4.5
    },
    instax_mini: {
      name: 'Instax Mini',
      w: 54,
      h: 86,
      iw: 46,
      ih: 62,
      x: 4,
      y: 5
    },
    instax_square: {
      name: 'Instax Square',
      w: 72,
      h: 86,
      iw: 62,
      ih: 62,
      x: 5,
      y: 5
    },
    passport: {
      name: 'Passport',
      w: 35,
      h: 45,
      iw: 35,
      ih: 45,
      x: 0,
      y: 0
    }
  };

  const PAPER_MM = {
    A4: [210, 297],
    Letter: [215.9, 279.4],
    '4x6': [101.6, 152.4],
    '5x7': [127, 177.8]
  };

  const MAX_ITEMS = 40;
  const MAX_PHOTOS = 12;
  const EDGE = 4;
  const GAP = 3;
  const MARGIN = 6;

  const fresh = () => ({
    base: null,
    photos: {},
    items: [],
    sel: null,
    landscape: false,
    paper: null
  });

  S.frame = 'none';
  S.sheet = fresh();

  let uid = 0;

  // ---------- Styles ----------
  const st = document.createElement('style');

  st.textContent = `
    .sbar {
      display: none;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 10px;
    }

    .sbar button {
      font: inherit;
      font-size: .82rem;
      font-weight: 700;
      border: 1.5px solid var(--line);
      background: #fff;
      border-radius: 9px;
      padding: 8px 10px;
      cursor: pointer;
      color: var(--ink);
    }

    .sbar button.pri {
      background: var(--ink);
      color: #fff;
      border-color: var(--ink);
    }

    .sbar button:disabled {
      opacity: .45;
      cursor: not-allowed;
    }

    .sc {
      position: absolute;
      background: #fff;
      box-shadow: 0 0 0 .6px #b9c0cc;
      touch-action: none;
      cursor: grab;
      user-select: none;
      -webkit-user-select: none;
    }

    .sc.sel {
      box-shadow: 0 0 0 2px #00a6d6;
      z-index: 2;
    }

    .sc:active {
      cursor: grabbing;
    }

    .sw {
      position: absolute;
      background-position: center;
      background-repeat: no-repeat;
      background-size: contain;
      background-color: #fff;
      pointer-events: none;
    }

    .gd {
      position: absolute;
      background: #d6246e;
      opacity: .85;
      display: none;
      pointer-events: none;
      z-index: 3;
    }

    #pwarn {
      color: #8a1236;
      font-weight: 600;
      font-size: .85rem;
      margin-top: 6px;
      display: none;
    }
  `;

  document.head.appendChild(st);

  // ---------- Style selection ----------
  const copiesRow = $('#copies').closest('.row');
  const copiesLabel = copiesRow.querySelector('label');

  const row = document.createElement('div');
  row.className = 'row';
  row.style.display = 'none';

  row.innerHTML =
    '<label>Style</label><div class="seg">' +
    '<button data-v="none" aria-pressed="true">Normal</button>' +
    '<button data-v="polaroid" aria-pressed="false">Polaroid</button>' +
    '<button data-v="instax_mini" aria-pressed="false">Instax Mini</button>' +
    '<button data-v="instax_square" aria-pressed="false">Instax Sq.</button>' +
    '<button data-v="passport" aria-pressed="false">Passport</button>' +
    '</div>';

  copiesRow.parentNode.insertBefore(row, copiesRow);

  // ---------- Sheet editor ----------
  const layer = document.createElement('div');

  layer.style.cssText =
    'display:none;position:absolute;inset:0';

  $('#paper').appendChild(layer);

  const bar = document.createElement('div');
  bar.className = 'sbar';

  bar.innerHTML =
    '<button class="pri" data-a="add">+ Add photos</button>' +
    '<button data-a="centre">Centre</button>' +
    '<button data-a="dup">Duplicate</button>' +
    '<button data-a="del">Remove</button>' +
    '<button data-a="arrange">Auto-arrange</button>' +
    '<button data-a="fill">Fill page</button>' +
    '<button data-a="rotate">Rotate sheet</button>';

  const warn = document.createElement('div');
  warn.id = 'pwarn';

  const note = $('#pnote');

  note.parentNode.insertBefore(bar, note.nextSibling);
  bar.parentNode.insertBefore(warn, bar.nextSibling);

  const multi = document.createElement('input');

  multi.type = 'file';
  multi.accept = 'image/*';
  multi.multiple = true;
  multi.hidden = true;

  document.body.appendChild(multi);

  // ---------- Helpers ----------
  const FR = (it) => FRAMES[it.frame] || FRAMES.polaroid;

  const dims = () => {
    const d = PAPER_MM[S.paper] || PAPER_MM.A4;

    return S.sheet.landscape
      ? [d[1], d[0]]
      : [d[0], d[1]];
  };

  const selItem = () =>
    S.sheet.items.find((i) => i.id === S.sheet.sel) || null;

  const newItem = (path, frame) => ({
    id: ++uid,
    path,
    frame,
    x: 0,
    y: 0
  });

  const refreshAll = () =>
    typeof refresh === 'function'
      ? refresh()
      : renderPreview();

  const setPressed = (v) => {
    row.querySelectorAll('button').forEach((b) => {
      b.setAttribute(
        'aria-pressed',
        String(b.dataset.v === v)
      );
    });
  };

  const imgSize = (url) =>
    new Promise((resolve) => {
      const img = new Image();

      img.onload = () =>
        resolve({
          url,
          w: img.naturalWidth,
          h: img.naturalHeight
        });

      img.onerror = () => resolve(null);
      img.src = url;
    });

  // ---------- Arrange photos on the sheet ----------
  function arrange() {
    const [W, H] = dims();

    const rows = [];
    let cur = null;

    S.sheet.items.forEach((it) => {
      const f = FR(it);

      if (
        !cur ||
        cur.w + GAP + f.w > W - 2 * MARGIN + 0.001
      ) {
        cur = {
          w: 0,
          h: 0,
          list: []
        };

        rows.push(cur);
      }

      cur.w += (cur.list.length ? GAP : 0) + f.w;
      cur.h = Math.max(cur.h, f.h);
      cur.list.push(it);
    });

    const totalH =
      rows.reduce((sum, r) => sum + r.h, 0) +
      GAP * Math.max(0, rows.length - 1);

    let y = (H - totalH) / 2;

    rows.forEach((r) => {
      let x = (W - r.w) / 2;

      r.list.forEach((it) => {
        const f = FR(it);

        it.x = x;
        it.y = y + (r.h - f.h) / 2;

        x += f.w + GAP;
      });

      y += r.h + GAP;
    });

    return totalH <= H - 2 * MARGIN + 0.001;
  }

  function countOutside() {
    const [W, H] = dims();
    let n = 0;

    S.sheet.items.forEach((it) => {
      const f = FR(it);

      if (
        it.x < EDGE - 0.01 ||
        it.y < EDGE - 0.01 ||
        it.x + f.w > W - EDGE + 0.01 ||
        it.y + f.h > H - EDGE + 0.01
      ) {
        n++;
      }
    });

    return n;
  }

  function ensureBase() {
    if (!S.doc || S.doc.kind !== 'image') return;

    if (S.sheet.base !== S.doc.path) {
      S.sheet = fresh();
      S.sheet.base = S.doc.path;

      if (S.doc.preview) {
        S.sheet.photos[S.doc.path] = {
          url: S.doc.preview.url,
          w: S.doc.preview.w,
          h: S.doc.preview.h
        };
      }
    }

    if (
      !S.sheet.items.length &&
      S.sheet.photos[S.doc.path] &&
      S.frame !== 'none'
    ) {
      const it = newItem(S.doc.path, S.frame);

      S.sheet.items.push(it);
      S.sheet.sel = it.id;

      arrange();
    }
  }

  // ---------- Frame UI ----------
  function applyFrameUI() {
    const fr = S.frame !== 'none';

    copiesLabel.textContent = fr ? 'Sheets' : 'Copies';

    const fit = $('#row-fit');

    if (fit) {
      fit.style.display =
        !fr && S.doc && S.doc.kind === 'image'
          ? 'flex'
          : 'none';
    }
  }

  function setStyle(v) {
    const was = S.frame;

    S.frame = v;
    setPressed(v);

    if (v !== 'none') {
      if (was === 'none') {
        S.paper = 'A4';
      }

      S.sheet.items.forEach((i) => {
        i.frame = v;
      });

      S.sheet.paper = null;
    }

    renderPapers();
    applyFrameUI();
    refreshAll();
  }

  row.addEventListener('click', (e) => {
    const b = e.target.closest('button');

    if (b) setStyle(b.dataset.v);
  });

  function resetAll() {
    S.frame = 'none';
    S.sheet = fresh();

    setPressed('none');

    row.style.display = 'none';
    bar.style.display = 'none';
    warn.style.display = 'none';

    layer.style.display = 'none';
    layer.innerHTML = '';

    copiesLabel.textContent = 'Copies';
  }

  // ---------- Drawing ----------
  let gv = null;
  let gh = null;

  const place = (c, it, W, H) => {
    const f = FR(it);

    c.style.left = (it.x / W * 100) + '%';
    c.style.top = (it.y / H * 100) + '%';
    c.style.width = (f.w / W * 100) + '%';
    c.style.height = (f.h / H * 100) + '%';
  };

  function select(id) {
    S.sheet.sel = id;

    layer.querySelectorAll('.sc').forEach((c) => {
      c.classList.toggle(
        'sel',
        Number(c.dataset.id) === id
      );
    });

    updateButtons();
  }

  function updateButtons() {
    const has = !!selItem();
    const n = S.sheet.items.length;

    bar.querySelector('[data-a=centre]').disabled = !has;
    bar.querySelector('[data-a=dup]').disabled =
      !has || n >= MAX_ITEMS;

    bar.querySelector('[data-a=del]').disabled = !has;
    bar.querySelector('[data-a=arrange]').disabled = n < 1;
    bar.querySelector('[data-a=fill]').disabled = n < 1;
  }

  function attachDrag(c, it, W, H) {
    c.addEventListener('pointerdown', (e) => {
      e.preventDefault();

      c.setPointerCapture(e.pointerId);
      select(it.id);

      const sx = e.clientX;
      const sy = e.clientY;
      const ox = it.x;
      const oy = it.y;
      const f = FR(it);

      const k = $('#paper').clientWidth / W;

      const move = (ev) => {
        let nx = ox + (ev.clientX - sx) / k;
        let ny = oy + (ev.clientY - sy) / k;

        nx = Math.max(
          EDGE,
          Math.min(W - EDGE - f.w, nx)
        );

        ny = Math.max(
          EDGE,
          Math.min(H - EDGE - f.h, ny)
        );

        const gX =
          Math.abs(nx + f.w / 2 - W / 2) < 2;

        const gY =
          Math.abs(ny + f.h / 2 - H / 2) < 2;

        if (gX) nx = W / 2 - f.w / 2;
        if (gY) ny = H / 2 - f.h / 2;

        gv.style.display = gX ? 'block' : 'none';
        gh.style.display = gY ? 'block' : 'none';

        it.x = nx;
        it.y = ny;

        place(c, it, W, H);
      };

      const up = () => {
        c.removeEventListener('pointermove', move);
        c.removeEventListener('pointerup', up);
        c.removeEventListener('pointercancel', up);

        gv.style.display = 'none';
        gh.style.display = 'none';

        checkFit();
      };

      c.addEventListener('pointermove', move);
      c.addEventListener('pointerup', up);
      c.addEventListener('pointercancel', up);
    });
  }

  function checkFit() {
    const bad = countOutside();
    const n = S.sheet.items.length;

    warn.style.display = bad ? 'block' : 'none';

    warn.textContent = bad
      ? `${bad} photo${bad > 1 ? 's are' : ' is'} off the printable area or too many for one sheet. Remove some or use Auto-arrange.`
      : '';

    $('#print').disabled = !!bad || n === 0;
  }

  function drawSheet() {
    const sh = S.sheet;

    if (sh.paper !== S.paper) {
      sh.paper = S.paper;
      arrange();
    }

    const [W, H] = dims();

    const paper = $('#paper');
    const nopv = $('#nopv');

    paper.style.display = 'block';
    nopv.style.display = 'none';

    const art = $('#art');

    if (art) art.style.display = 'none';

    layer.style.display = 'block';
    layer.innerHTML = '';

    const wrap = $('#sheetwrap').clientWidth - 32;

    const scale = Math.min(
      Math.min(340, wrap > 0 ? wrap : 260) / W,
      380 / H
    );

    paper.style.width = (W * scale) + 'px';
    paper.style.height = (H * scale) + 'px';

    sh.items.forEach((it) => {
      const f = FR(it);
      const ph = sh.photos[it.path];

      if (!ph) return;

      const c = document.createElement('div');

      c.className =
        'sc' + (it.id === sh.sel ? ' sel' : '');

      c.dataset.id = it.id;

      place(c, it, W, H);

      const w = document.createElement('div');
      w.className = 'sw';

      // Match the PDF image window and show the full photo.
      w.style.cssText = `
        left: ${f.x / f.w * 100}%;
        top: ${f.y / f.h * 100}%;
        width: ${f.iw / f.w * 100}%;
        height: ${f.ih / f.h * 100}%;
        background-image: url("${ph.url}");
        background-size: contain;
        background-position: center;
        background-repeat: no-repeat;
        background-color: #ffffff;
        filter: ${S.color ? 'none' : 'grayscale(1)'};
      `;

      c.appendChild(w);
      layer.appendChild(c);

      attachDrag(c, it, W, H);
    });

    gv = document.createElement('div');
    gv.className = 'gd';
    gv.style.cssText =
      'left:50%;top:0;bottom:0;width:1px';

    gh = document.createElement('div');
    gh.className = 'gd';
    gh.style.cssText =
      'top:50%;left:0;right:0;height:1px';

    layer.appendChild(gv);
    layer.appendChild(gh);

    const n = sh.items.length;

    note.textContent =
      `${n} photo${n === 1 ? '' : 's'} on a ${PAPER_NAME[S.paper]} sheet` +
      `${sh.landscape ? ' (sideways)' : ''}. ` +
      'Drag a photo to move it. Tap to select, then use Centre, Duplicate or Remove. ' +
      `${S.copies} sheet${S.copies > 1 ? 's' : ''} will print. ` +
      'Cut along the thin grey lines.';

    updateButtons();
    checkFit();
  }

  // ---------- Editor buttons ----------
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button');

    if (!b || b.disabled) return;

    const a = b.dataset.a;
    const it = selItem();
    const [W, H] = dims();
    const sh = S.sheet;

    if (a === 'add') {
      multi.click();
      return;
    }

    if (a === 'centre' && it) {
      const f = FR(it);

      it.x = (W - f.w) / 2;
      it.y = (H - f.h) / 2;
    }

    if (a === 'dup' && it && sh.items.length < MAX_ITEMS) {
      const f = FR(it);
      const d = newItem(it.path, it.frame);

      d.x = Math.min(W - EDGE - f.w, it.x + 8);
      d.y = Math.min(H - EDGE - f.h, it.y + 8);

      sh.items.push(d);
      sh.sel = d.id;
    }

    if (a === 'del' && it) {
      const i = sh.items.indexOf(it);

      sh.items.splice(i, 1);

      sh.sel = sh.items.length
        ? sh.items[Math.min(i, sh.items.length - 1)].id
        : null;
    }

    if (a === 'arrange') {
      arrange();
    }

    if (a === 'fill') {
      const src = it || sh.items[0];
      let guard = 0;

      while (
        src &&
        sh.items.length < MAX_ITEMS &&
        guard++ < 60
      ) {
        sh.items.push(newItem(src.path, src.frame));

        if (!arrange()) {
          sh.items.pop();
          break;
        }
      }

      arrange();
    }

    if (a === 'rotate') {
      sh.landscape = !sh.landscape;
      arrange();
    }

    drawSheet();
  });

  // ---------- Add multiple photos ----------
  multi.addEventListener('change', async (e) => {
    const files = [...e.target.files];

    e.target.value = '';

    if (!files.length) return;

    showErr('');

    if (S.frame === 'none') {
      setStyle('polaroid');
    }

    ensureBase();

    $('#print').disabled = true;

    let added = 0;

    for (let i = 0; i < files.length; i++) {
      const f = files[i];

      if (Object.keys(S.sheet.photos).length >= MAX_PHOTOS) {
        showErr(
          `You can use up to ${MAX_PHOTOS} different photos on one sheet.`
        );
        break;
      }

      if (!f.type.startsWith('image/')) {
        showErr('Only photos can be added to a sheet.');
        continue;
      }

      if (f.size > 25 * 1024 * 1024) {
        showErr(f.name + ' is too large (max 25 MB).');
        continue;
      }

      note.textContent =
        `Uploading photo ${i + 1} of ${files.length}…`;

      try {
        if (!SB) {
          throw new Error('Still loading. Try again in a second.');
        }

        const u = await api('/api/upload-url', {
          method: 'POST',
          headers: JSONH,
          body: JSON.stringify({ name: f.name })
        });

        const up = await SB.storage
          .from('uploads')
          .uploadToSignedUrl(u.path, u.token, f);

        if (up.error) {
          throw new Error(up.error.message);
        }

        const info = await imgSize(URL.createObjectURL(f));

        if (!info) {
          throw new Error(f.name + ' could not be read.');
        }

        S.sheet.photos[u.path] = info;

        const it = newItem(u.path, S.frame);

        S.sheet.items.push(it);
        S.sheet.sel = it.id;

        added++;
      } catch (err) {
        showErr(err.message);
      }
    }

    if (added) {
      arrange();
      S.sheet.paper = S.paper;
    }

    refreshAll();
  });

  // ---------- Connect to existing preview ----------
  const origPreview = window.renderPreview;

  window.renderPreview = function () {
    const isPhoto =
      S.mode === 'photo' &&
      S.doc &&
      S.doc.kind === 'image';

    row.style.display = isPhoto ? 'flex' : 'none';

    ensureBase();

    const sheetMode =
      isPhoto &&
      S.frame !== 'none' &&
      S.doc.preview;

    bar.style.display =
      isPhoto && S.doc.preview ? 'flex' : 'none';

    bar.querySelectorAll('button').forEach((b) => {
      if (b.dataset.a !== 'add') {
        b.style.display = sheetMode ? '' : 'none';
      }
    });

    if (sheetMode) {
      return drawSheet();
    }

    layer.style.display = 'none';
    warn.style.display = 'none';

    const art = $('#art');

    if (art) art.style.display = 'block';

    if (S.doc) {
      $('#print').disabled = false;
    }

    return origPreview();
  };

  window.addEventListener('resize', () => {
    window.renderPreview();
  });

  if (typeof setMode === 'function') {
    const origSetMode = window.setMode;

    window.setMode = function (m) {
      origSetMode(m);
      resetAll();
    };
  }

  // ---------- Copies ----------
  const minus0 = $('#minus').onclick;

  $('#minus').onclick = () => {
    if (minus0) minus0();
    refreshAll();
  };

  $('#plus').onclick = () => {
    S.copies = Math.min(20, S.copies + 1);
    $('#copies').textContent = S.copies;
    refreshAll();
  };

  // ---------- Send layout to backend ----------
  const api0 = window.api;

  window.api = function (path, opts) {
    if (
      (path === '/api/print' || path === '/api/pay') &&
      opts &&
      opts.body &&
      S.frame !== 'none' &&
      S.sheet.items.length
    ) {
      try {
        const b = JSON.parse(opts.body);

        b.frame = S.frame;

        b.layout = {
          landscape: S.sheet.landscape,
          items: S.sheet.items.map((i) => ({
            path: i.path,
            frame: i.frame,
            x: +i.x.toFixed(2),
            y: +i.y.toFixed(2)
          }))
        };

        opts = Object.assign({}, opts, {
          body: JSON.stringify(b)
        });
      } catch (e) {
        // Ignore invalid JSON.
      }
    }

    return api0(path, opts);
  };

  // ---------- Price ----------
  if (typeof quote === 'function') {
    const quote0 = window.quote;

    window.quote = function () {
      if (
        S.frame !== 'none' &&
        S.prices &&
        S.live &&
        S.doc
      ) {
        return (
          (S.prices.frame != null ? S.prices.frame : 10) *
          S.sheet.items.length *
          S.copies
        );
      }

      return quote0();
    };
  }
})();
