// polaroid.js — adds Polaroid / Instax framed photos to the existing print page.
// Loaded with one line at the end of index.html. It does not replace anything in that page.
(function () {
  if (typeof S === 'undefined' || typeof renderPreview !== 'function') return;

  // sizes in mm (must match agent/frames.js)
  const FRAMES = {
    polaroid:      { name: 'Polaroid',      w: 88, h: 107, iw: 79, ih: 79, x: 4.5, y: 4.5 },
    instax_mini:   { name: 'Instax Mini',   w: 54, h: 86,  iw: 46, ih: 62, x: 4,   y: 5 },
    instax_square: { name: 'Instax Square', w: 72, h: 86,  iw: 62, ih: 62, x: 5,   y: 5 },
  };
  function layoutSheet(pw, ph, f) {
    const M = 6, G = 3; let best = null;
    for (const [W, H] of [[pw, ph], [ph, pw]]) {
      const cols = Math.floor((W - 2 * M + G) / (f.w + G)), rows = Math.floor((H - 2 * M + G) / (f.h + G));
      const per = cols * rows;
      if (per > 0 && (!best || per >= best.per * 1.5)) best = { W, H, cols, rows, per };
    }
    if (!best) return null;
    const gw = best.cols * f.w + (best.cols - 1) * G, gh = best.rows * f.h + (best.rows - 1) * G;
    const ox = (best.W - gw) / 2, oy = (best.H - gh) / 2, cells = [];
    for (let r = 0; r < best.rows; r++) for (let c = 0; c < best.cols; c++) cells.push({ x: ox + c * (f.w + G), y: oy + r * (f.h + G) });
    return { W: best.W, H: best.H, per: best.per, cells };
  }

  S.frame = 'none';

  // ---- 1) the "Style" row, placed just above Copies ----
  const copiesRow = $('#copies').closest('.row');
  const copiesLabel = copiesRow.querySelector('label');
  const row = document.createElement('div');
  row.className = 'row'; row.style.display = 'none';
  row.innerHTML = '<label>Style</label><div class="seg">'
    + '<button data-v="none" aria-pressed="true">Normal</button>'
    + '<button data-v="polaroid" aria-pressed="false">Polaroid</button>'
    + '<button data-v="instax_mini" aria-pressed="false">Instax Mini</button>'
    + '<button data-v="instax_square" aria-pressed="false">Instax Sq.</button></div>';
  copiesRow.parentNode.insertBefore(row, copiesRow);

  // ---- 2) a layer on the preview paper for the framed photos ----
  const layer = document.createElement('div');
  layer.style.cssText = 'display:none;position:absolute;inset:0';
  $('#paper').appendChild(layer);

  const refreshAll = () => (typeof refresh === 'function' ? refresh() : renderPreview());

  function setPressed(v) {
    row.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
  }
  function applyFrameUI() {
    const fr = S.frame !== 'none';
    copiesLabel.textContent = fr ? 'Photos' : 'Copies';
    const fit = $('#row-fit');
    if (fit) fit.style.display = (!fr && S.doc && S.doc.kind === 'image') ? 'flex' : 'none';
    if (!fr && S.copies > 20) { S.copies = 20; $('#copies').textContent = 20; }
  }
  function resetFrame() {
    S.frame = 'none'; setPressed('none'); row.style.display = 'none';
    layer.style.display = 'none'; copiesLabel.textContent = 'Copies';
  }

  row.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    S.frame = b.dataset.v; setPressed(S.frame);
    if (S.frame !== 'none') S.paper = 'A4';       // framed photos are packed onto an A4 sheet by default
    renderPapers(); applyFrameUI(); refreshAll();
  });

  // ---- 3) the framed preview ----
  function framePreview(pv) {
    const f = FRAMES[S.frame], paper = $('#paper'), note = $('#pnote'), nopv = $('#nopv');
    const L = layoutSheet(PAPER_DIM[S.paper][0] / 72 * 25.4, PAPER_DIM[S.paper][1] / 72 * 25.4, f);
    const art = $('#art'); if (art) art.style.display = 'none';
    layer.style.display = 'block'; layer.innerHTML = '';
    if (!L) {
      paper.style.display = 'none'; nopv.style.display = 'block'; $('#print').disabled = true;
      nopv.textContent = f.name + " frames don't fit on " + PAPER_NAME[S.paper] + '. Choose A4.'; note.textContent = '';
      return;
    }
    paper.style.display = 'block'; nopv.style.display = 'none'; $('#print').disabled = false;
    const wrap = $('#sheetwrap').clientWidth - 32;
    const scale = Math.min(Math.min(300, wrap > 0 ? wrap : 260) / L.W, 300 / L.H);
    paper.style.width = (L.W * scale) + 'px'; paper.style.height = (L.H * scale) + 'px';
    const n = Math.min(S.copies, L.per);
    for (let i = 0; i < n; i++) {
      const c = L.cells[i], card = document.createElement('div'), win = document.createElement('div');
      card.style.cssText = 'position:absolute;background:#fff;box-shadow:0 0 0 .6px #b9c0cc;left:' + (c.x / L.W * 100) + '%;top:' + (c.y / L.H * 100) + '%;width:' + (f.w / L.W * 100) + '%;height:' + (f.h / L.H * 100) + '%';
      win.style.cssText = 'position:absolute;background:url(' + pv.url + ') center/cover;filter:' + (S.color ? 'none' : 'grayscale(1)') + ';left:' + (f.x / f.w * 100) + '%;top:' + (f.y / f.h * 100) + '%;width:' + (f.iw / f.w * 100) + '%;height:' + (f.ih / f.h * 100) + '%';
      card.appendChild(win); layer.appendChild(card);
    }
    const sheets = Math.ceil(S.copies / L.per);
    note.textContent = f.name + ': ' + L.per + ' per ' + PAPER_NAME[S.paper] + ' sheet. ' + S.copies + ' photo' + (S.copies > 1 ? 's' : '')
      + ' = ' + sheets + ' sheet' + (sheets > 1 ? 's' : '') + '. Cut along the thin grey lines. Each picture is centre-cropped to fit its window.';
  }

  // ---- 4) hook into the page's own functions ----
  const origPreview = window.renderPreview;
  window.renderPreview = function () {
    row.style.display = (S.mode === 'photo' && S.doc && S.doc.kind === 'image') ? 'flex' : 'none';
    if (S.frame !== 'none' && S.doc && S.doc.kind === 'image' && S.doc.preview) return framePreview(S.doc.preview);
    layer.style.display = 'none';
    const art = $('#art'); if (art) art.style.display = 'block';
    if (S.doc) $('#print').disabled = false;
    return origPreview();
  };
  window.addEventListener('resize', () => window.renderPreview());

  if (typeof setMode === 'function') {
    const origSetMode = window.setMode;
    window.setMode = function (m) { origSetMode(m); resetFrame(); };
  }

  // more copies allowed for framed photos (up to 40)
  const minus0 = $('#minus').onclick;
  $('#minus').onclick = () => { if (minus0) minus0(); refreshAll(); };
  $('#plus').onclick = () => {
    S.copies = Math.min(S.frame !== 'none' ? 40 : 20, S.copies + 1);
    $('#copies').textContent = S.copies; refreshAll();
  };

  // tell the server which style was chosen
  const api0 = window.api;
  window.api = function (path, opts) {
    if ((path === '/api/print' || path === '/api/pay') && opts && opts.body && S.frame !== 'none') {
      try { const b = JSON.parse(opts.body); b.frame = S.frame; opts = Object.assign({}, opts, { body: JSON.stringify(b) }); } catch (e) { /* ignore */ }
    }
    return api0(path, opts);
  };

  // price shown at the bottom, only if the payment version is installed
  if (typeof quote === 'function') {
    const quote0 = window.quote;
    window.quote = function () {
      if (S.frame !== 'none' && S.prices && S.live && S.doc) return (S.prices.frame != null ? S.prices.frame : 10) * S.copies;
      return quote0();
    };
  }
})();
