// printer.js — sends a PDF to the OS print system.
// USB and Wi-Fi both appear as a normal installed printer in your OS,
// so the same code works for either connection.
const { execFile } = require('child_process');

const isWin = process.platform === 'win32';

function run(cmd, args, timeout = 120000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message || '').trim()));
      resolve(stdout);
    });
  });
}

async function listPrinters() {
  if (isWin) {
    const { getPrinters } = require('pdf-to-printer');
    return (await getPrinters()).map((p) => p.name);
  }
  const out = await run('lpstat', ['-e']).catch(() => '');
  return out.split('\n').map((s) => s.trim()).filter(Boolean);
}

/**
 * opts: { printer, copies, color (bool), paper ('A4'|'4x6'|'5x7'|'Letter'),
 *         pages ('1-3,5' or ''), photo (bool) }
 */
async function printPdf(file, opts) {
  const copies = Math.max(1, Math.min(99, parseInt(opts.copies, 10) || 1));

  if (isWin) {
    const { print } = require('pdf-to-printer');
    const o = { copies, monochrome: !opts.color,    scale: opts.exact ? 'noscale' : 'fit' };
    if (opts.printer) o.printer = opts.printer;
    if (opts.pages) o.pages = opts.pages;
    // Only pass paper names Windows drivers reliably know.
    // For 4x6 / 5x7, set the paper in the printer's driver defaults (see README).
    if (['A4', 'A5', 'Letter'].includes(opts.paper)) o.paperSize = opts.paper;
    await print(file, o);
    return;
  }

  // macOS / Linux (CUPS)
  const args = [];
  if (opts.printer) args.push('-d', opts.printer);
  args.push('-n', String(copies));
     args.push('-o', opts.exact ? 'scaling=100' : 'fit-to-page');
  args.push('-o', opts.color ? 'print-color-mode=color' : 'print-color-mode=monochrome');
  if (opts.paper === 'A4' || opts.paper === 'Letter') args.push('-o', `media=${opts.paper}`);
  else if (opts.paper === '4x6') args.push('-o', 'media=' + (process.env.MEDIA_4X6 || 'Custom.4x6in'));
  else if (opts.paper === '5x7') args.push('-o', 'media=' + (process.env.MEDIA_5X7 || 'Custom.5x7in'));
  if (opts.photo) args.push('-o', 'print-quality=5');
  if (opts.pages) args.push('-P', opts.pages);
  args.push(file);
  await run('lp', args);
}

module.exports = { listPrinters, printPdf, run };
