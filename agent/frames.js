// frames.js — builds a print sheet of Polaroid / Instax style framed photos.
// All sizes are in millimetres. The same numbers are used by the website preview.
const fs = require('fs');
const path = require('path');
const os = require('os');
const sharp = require('sharp');
const { PDFDocument, rgb } = require('pdf-lib');

// w,h = whole frame. iw,ih = the picture window. x,y = gap from frame's left / top edge to the window.
const FRAMES = {
  polaroid:      { name: 'Polaroid',      w: 88, h: 107, iw: 79, ih: 79, x: 4.5, y: 4.5 },
  instax_mini:   { name: 'Instax Mini',   w: 54, h: 86,  iw: 46, ih: 62, x: 4,   y: 5 },
  instax_square: { name: 'Instax Square', w: 72, h: 86,  iw: 62, ih: 62, x: 5,   y: 5 },
};

const PAPER_MM = { A4: [210, 297], Letter: [215.9, 279.4], '4x6': [101.6, 152.4], '5x7': [127, 177.8] };

// Work out how many frames fit on one sheet (6 mm safe margin, 3 mm gap for cutting).
function layoutSheet(pw, ph, f) {
  const M = 6, G = 3;
  let best = null;
  for (const [W, H] of [[pw, ph], [ph, pw]]) {          // upright first
    const cols = Math.floor((W - 2 * M + G) / (f.w + G));
    const rows = Math.floor((H - 2 * M + G) / (f.h + G));
    const per = cols * rows;
    // keep the normal upright sheet unless turning it sideways fits at least 1.5x as many
    if (per > 0 && (!best || per >= best.per * 1.5)) best = { W, H, cols, rows, per };
  }
  if (!best) return null;
  const gw = best.cols * f.w + (best.cols - 1) * G;
  const gh = best.rows * f.h + (best.rows - 1) * G;
  const ox = (best.W - gw) / 2, oy = (best.H - gh) / 2;
  const cells = [];
  for (let r = 0; r < best.rows; r++)
    for (let c = 0; c < best.cols; c++) cells.push({ x: ox + c * (f.w + G), y: oy + r * (f.h + G) });
  return { W: best.W, H: best.H, per: best.per, cells };
}

// Make a PDF with `copies` framed photos, packed onto as many sheets as needed.
async function framedPdf(file, frameId, paper, copies, outDir) {
  const f = FRAMES[frameId];
  if (!f) throw new Error('Unknown frame style.');
  const [pw, ph] = PAPER_MM[paper] || PAPER_MM.A4;
  const L = layoutSheet(pw, ph, f);
  if (!L) throw new Error(`${f.name} frames do not fit on ${paper} paper.`);
  const pt = (mm) => (mm * 72) / 25.4;

  // crop the photo to the picture window (centre crop) at 300 dpi
  const jpg = await sharp(file).rotate()
    .resize(Math.round((f.iw / 25.4) * 300), Math.round((f.ih / 25.4) * 300), { fit: 'cover', position: 'centre' })
    .flatten({ background: '#ffffff' }).jpeg({ quality: 95 }).toBuffer();

  const pdf = await PDFDocument.create();
  const img = await pdf.embedJpg(jpg);
  let left = Math.max(1, Math.min(60, copies));
  while (left > 0) {
    const page = pdf.addPage([pt(L.W), pt(L.H)]);
    for (const c of L.cells) {
      if (left <= 0) break;
      left--;
      // white card with a thin grey line to cut along
      page.drawRectangle({
        x: pt(c.x), y: pt(L.H - c.y - f.h), width: pt(f.w), height: pt(f.h),
        color: rgb(1, 1, 1), borderColor: rgb(0.72, 0.72, 0.72), borderWidth: 0.4,
      });
      page.drawImage(img, { x: pt(c.x + f.x), y: pt(L.H - c.y - f.y - f.ih), width: pt(f.iw), height: pt(f.ih) });
    }
  }
  const out = path.join(outDir || os.tmpdir(), 'frame-' + Date.now() + '.pdf');
  fs.writeFileSync(out, await pdf.save());
  return out;
}

module.exports = { FRAMES, PAPER_MM, layoutSheet, framedPdf };
