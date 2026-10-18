/**
 * frames.js — Polaroid / Instax framed photo printing.
 * All dimensions are in millimetres.
 */

const fs = require("fs");
const path = require("path");
const os = require("os");
const sharp = require("sharp");
const { PDFDocument, rgb } = require("pdf-lib");

// w,h = complete frame.
// iw,ih = picture window.
// x,y = picture window offset from frame's top-left corner.
const FRAMES = {
  polaroid: {
    name: "Polaroid",
    w: 88.47,
    h: 107.52,
    iw: 76.8,
    ih: 78.94,
    x: 5.835,
    y: 4.5,
  },

  instax_mini: {
    name: "Instax Mini",
    w: 54,
    h: 86,
    iw: 46,
    ih: 62,
    x: 4,
    y: 5,
  },

  instax_square: {
    name: "Instax Square",
    w: 72,
    h: 86,
    iw: 62,
    ih: 62,
    x: 5,
    y: 5,
  },

  passport: {
    name: "Passport",
    w: 35,
    h: 45,
    iw: 35,
    ih: 45,
    x: 0,
    y: 0,
  },
};

// "4 Photos" page: 2 x 2 photos that fill the page.
// 1 cm border on every side, 0.5 cm gap between the photos.
const GRID_MARGIN = 10;
const GRID_GAP = 5;

function gridCell(W, H) {
  const w = (W - 2 * GRID_MARGIN - GRID_GAP) / 2;
  const h = (H - 2 * GRID_MARGIN - GRID_GAP) / 2;

  return { name: "4 Photos", w, h, iw: w, ih: h, x: 0, y: 0 };
}

const PAPER_MM = {
  A4: [210, 297],
  Letter: [215.9, 279.4],
  "4x6": [101.6, 152.4],
  "5x7": [127, 177.8],
};

// Work out how many frames fit on a sheet.
function layoutSheet(pw, ph, f) {
  const M = 6;
  const G = 3;

  let best = null;

  for (const [W, H] of [
    [pw, ph],
    [ph, pw],
  ]) {
    const cols = Math.floor((W - 2 * M + G) / (f.w + G));
    const rows = Math.floor((H - 2 * M + G) / (f.h + G));
    const per = cols * rows;

    if (per > 0 && (!best || per >= best.per * 1.5)) {
      best = { W, H, cols, rows, per };
    }
  }

  if (!best) return null;

  const gw = best.cols * f.w + (best.cols - 1) * G;
  const gh = best.rows * f.h + (best.rows - 1) * G;

  const ox = (best.W - gw) / 2;
  const oy = (best.H - gh) / 2;

  const cells = [];

  for (let r = 0; r < best.rows; r++) {
    for (let c = 0; c < best.cols; c++) {
      cells.push({
        x: ox + c * (f.w + G),
        y: oy + r * (f.h + G),
      });
    }
  }

  return {
    W: best.W,
    H: best.H,
    per: best.per,
    cells,
  };
}

/**
 * Prepare a photo for the picture window.
 * fit = "fit"  : preserve the entire photo without cropping (default).
 *               White space fills unused parts of the picture window.
 * fit = "fill" : fill the whole picture window and crop the edges.
 */
async function preparePhoto(file, f, fit = "fit") {
  const width = Math.round((f.iw / 25.4) * 300);
  const height = Math.round((f.ih / 25.4) * 300);

  return sharp(file)
    .rotate()
    .resize(width, height, {
      fit: fit === "fill" ? "cover" : "contain",
      position: "centre",
      background: "#ffffff",
    })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 95 })
    .toBuffer();
}

// Make a PDF with framed photos packed onto sheets.
async function framedPdf(file, frameId, paper, copies, outDir) {
  const f = FRAMES[frameId];

  if (!f) {
    throw new Error("Unknown frame style.");
  }

  const [pw, ph] = PAPER_MM[paper] || PAPER_MM.A4;
  const L = layoutSheet(pw, ph, f);

  if (!L) {
    throw new Error(`${f.name} frames do not fit on ${paper} paper.`);
  }

  const pt = (mm) => (mm * 72) / 25.4;
  const jpg = await preparePhoto(file, f);

  const pdf = await PDFDocument.create();
  const img = await pdf.embedJpg(jpg);

  let left = Math.max(1, Math.min(60, Number(copies) || 1));

  while (left > 0) {
    const page = pdf.addPage([pt(L.W), pt(L.H)]);

    for (const c of L.cells) {
      if (left <= 0) break;

      left--;

      // White frame with a thin grey cutting border.
      page.drawRectangle({
        x: pt(c.x),
        y: pt(L.H - c.y - f.h),
        width: pt(f.w),
        height: pt(f.h),
        color: rgb(1, 1, 1),
        borderColor: rgb(0.72, 0.72, 0.72),
        borderWidth: 0.4,
      });

      // Place the complete image inside the picture window.
      page.drawImage(img, {
        x: pt(c.x + f.x),
        y: pt(L.H - c.y - f.y - f.ih),
        width: pt(f.iw),
        height: pt(f.ih),
      });
    }
  }

  const out = path.join(
    outDir || os.tmpdir(),
    "frame-" + Date.now() + ".pdf"
  );

  fs.writeFileSync(out, await pdf.save());

  return out;
}

/**
 * Build one sheet from the website editor layout.
 *
 * layout = {
 *   landscape: boolean,
 *   fit: "fit" | "fill",     // "Photo in frame" choice on the website
 *   items: [{ path, frame, x, y }]
 * }
 *
 * x,y are top-left coordinates in mm.
 * files maps storage paths to local file paths.
 */
async function layoutPdf(files, layout, paper, outDir) {
  let [W, H] = PAPER_MM[paper] || PAPER_MM.A4;

  if (layout.landscape) {
    [W, H] = [H, W];
  }

  const fit = layout.fit === "fill" ? "fill" : "fit";

  const pt = (mm) => (mm * 72) / 25.4;

  const clamp = (v, lo, hi) =>
    Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : lo));

  const pdf = await PDFDocument.create();
  const page = pdf.addPage([pt(W), pt(H)]);

  const cache = new Map();
  let drawn = 0;
  let gridIndex = 0;

  for (const it of layout.items) {
    const isGrid = it.frame === "grid4";
    const f = isGrid ? gridCell(W, H) : FRAMES[it.frame];

    if (!f || !files[it.path]) continue;

    const key = it.path + "|" + it.frame + "|" + fit;

    if (!cache.has(key)) {
      const jpg = await preparePhoto(files[it.path], f, fit);
      cache.set(key, await pdf.embedJpg(jpg));
    }

    let x = clamp(Number(it.x), 0, W - f.w);
    let y = clamp(Number(it.y), 0, H - f.h);

    if (isGrid) {
      // The 4 cells are fixed: left to right, top to bottom.
      if (gridIndex > 3) continue;

      x = GRID_MARGIN + (gridIndex % 2) * (f.w + GRID_GAP);
      y = GRID_MARGIN + Math.floor(gridIndex / 2) * (f.h + GRID_GAP);
      gridIndex++;
    } else {
      // Complete white frame with a thin grey cutting border.
      page.drawRectangle({
        x: pt(x),
        y: pt(H - y - f.h),
        width: pt(f.w),
        height: pt(f.h),
        color: rgb(1, 1, 1),
        borderColor: rgb(0.72, 0.72, 0.72),
        borderWidth: 0.4,
      });
    }

    // Same picture window and same fit rule as the website preview.
    page.drawImage(cache.get(key), {
      x: pt(x + f.x),
      y: pt(H - y - f.y - f.ih),
      width: pt(f.iw),
      height: pt(f.ih),
    });

    drawn++;
  }

  if (!drawn) {
    throw new Error("The sheet has no photos on it.");
  }

  const out = path.join(
    outDir || os.tmpdir(),
    "sheet-" + Date.now() + ".pdf"
  );

  fs.writeFileSync(out, await pdf.save());

  return out;
}

module.exports = {
  FRAMES,
  PAPER_MM,
  layoutSheet,
  framedPdf,
  layoutPdf,
};