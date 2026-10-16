// agent.js — runs on a small always-on computer next to the printer
// (Raspberry Pi, old PC, mini PC). It only makes OUTGOING connections,
// so no tunnel, port forwarding or router settings are needed.
require('dotenv').config();
const fs = require('fs');
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const { PDFDocument } = require('pdf-lib');
const { createClient } = require('@supabase/supabase-js');
const printer = require('./printer');
const { framedPdf, layoutPdf } = require('./frames');

const PRINTER_NAME = process.env.PRINTER_NAME || '';
const SOFFICE = process.env.SOFFICE_PATH || 'soffice';
const MAX_PAGES = parseInt(process.env.MAX_PAGES, 10) || 30;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'qrprint-'));

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false },
});

const PAPER = { A4: [595.28, 841.89], Letter: [612, 792], '4x6': [288, 432], '5x7': [360, 504] };
const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function heartbeat() {
  await sb.from('agent').upsert({ id: 1, last_seen: new Date().toISOString() });
}

async function imageToPdf(file, paper, fit, photo) {
  let [w, h] = PAPER[paper] || PAPER.A4;
  const meta = await sharp(file).rotate().metadata();
  if ((meta.width > meta.height) !== (w > h)) [w, h] = [h, w];
  const margin = photo ? 0 : 28;
  const pxW = Math.round(((w - margin * 2) / 72) * 300);
  const pxH = Math.round(((h - margin * 2) / 72) * 300);
  const jpg = await sharp(file).rotate()
    .resize(pxW, pxH, { fit: fit === 'fill' ? 'cover' : 'contain', background: '#ffffff' })
    .flatten({ background: '#ffffff' }).jpeg({ quality: 95 }).toBuffer();
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([w, h]);
  page.drawImage(await pdf.embedJpg(jpg), { x: margin, y: margin, width: w - margin * 2, height: h - margin * 2 });
  const out = path.join(TMP, 'img-' + Date.now() + '.pdf');
  fs.writeFileSync(out, await pdf.save());
  return out;
}

async function officeToPdf(file) {
  await printer.run(SOFFICE, ['--headless', '--convert-to', 'pdf', '--outdir', TMP, file], 90000);
  const out = path.join(TMP, path.basename(file).replace(/\.[^.]+$/, '.pdf'));
  if (!fs.existsSync(out)) throw new Error('Could not convert the document. Install LibreOffice or upload a PDF.');
  return out;
}

async function setJob(id, status, message) {
  await sb.from('jobs').update({ status, message }).eq('id', id);
}

async function downloadTo(storagePath, dest) {
  const { data, error } = await sb.storage.from('uploads').download(storagePath);
  if (error) throw new Error('Download failed: ' + error.message);
  fs.writeFileSync(dest, Buffer.from(await data.arrayBuffer()));
}

async function process_(job) {
  const o = job.options || {};
  const ext = path.extname(job.file_path).toLowerCase();
  const local = path.join(TMP, job.id + ext);
  const made = [local];
  const stored = [job.file_path];   // files in storage to delete afterwards
  try {
    await downloadTo(job.file_path, local);

    let pdfPath = local;
    const layout = job.kind === 'image' && o.layout && Array.isArray(o.layout.items) && o.layout.items.length ? o.layout : null;
    const framed = job.kind === 'image' && o.frame && o.frame !== 'none';
    if (layout) {
      // photo sheet from the website editor: several photos at exact positions
      const files = {};
      for (const p of [...new Set(layout.items.map((i) => i.path))]) {
        const dest = path.join(TMP, 'L-' + p);
        await downloadTo(p, dest); files[p] = dest; made.push(dest); stored.push(p);
      }
      pdfPath = await layoutPdf(files, layout, o.paper, TMP); made.push(pdfPath);
    } else if (framed) {
      pdfPath = await framedPdf(local, o.frame, o.paper, o.copies, TMP); made.push(pdfPath);
    } else if (job.kind === 'image') {
      pdfPath = await imageToPdf(local, o.paper, o.fit, o.mode === 'photo'); made.push(pdfPath);
    } else if (ext !== '.pdf') {
      pdfPath = await officeToPdf(local); made.push(pdfPath);
    }
    if (job.kind !== 'image') {
      const pages = (await PDFDocument.load(fs.readFileSync(pdfPath))).getPageCount();
      if (pages > MAX_PAGES) throw new Error(`Too many pages (${pages}). Max is ${MAX_PAGES}.`);
    }
    await printer.printPdf(pdfPath, {
      printer: PRINTER_NAME, copies: framed && !layout ? 1 : o.copies, color: o.color, paper: o.paper, exact: framed || !!layout,
      pages: job.kind === 'image' ? '' : o.pages, photo: o.mode === 'photo',
    });
    await setJob(job.id, 'done', 'Printed! Collect it from the printer.');
    log('DONE', job.orig_name);
  } catch (e) {
    log('ERROR', e.message);
    await setJob(job.id, 'error', 'Print failed: ' + e.message);
  } finally {
    made.forEach((f) => fs.unlink(f, () => {}));
    sb.storage.from('uploads').remove([...new Set(stored)]).catch(() => {});
  }
}

async function tick() {
  const { data: next } = await sb.from('jobs').select('id').eq('status', 'queued')
    .order('created_at', { ascending: true }).limit(1);
  if (!next || !next.length) return;
  // claim it (prevents double printing if two agents ever run)
  const { data: claimed } = await sb.from('jobs')
    .update({ status: 'printing', message: 'Printing now…' })
    .eq('id', next[0].id).eq('status', 'queued').select('*');
  if (!claimed || !claimed.length) return;
  log('PRINTING', claimed[0].orig_name);
  await process_(claimed[0]);
}

async function cleanup() {
  const old = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
  await sb.from('jobs').delete().lt('created_at', old);
  await sb.from('payments').delete().lt('created_at', old);
}

(async function main() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) {
    console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_KEY in agent/.env');
    process.exit(1);
  }
  log('Agent started. Printer:', PRINTER_NAME || '(system default)');
  printer.listPrinters().then((l) => log('Installed printers:', l.join(' | ') || 'none found'));

  // jobs left "printing" by a crash get re-queued
  await sb.from('jobs').update({ status: 'queued', message: 'Waiting for the printer…' }).eq('status', 'printing');

  let beat = 0, clean = 0;
  for (;;) {
    try {
      if (Date.now() - beat > 15000) { await heartbeat(); beat = Date.now(); }
      if (Date.now() - clean > 3600000) { await cleanup(); clean = Date.now(); }
      await tick();
    } catch (e) { log('Loop error:', e.message); }
    await sleep(3000);
  }
})();