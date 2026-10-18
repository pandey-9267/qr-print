const { sb, guard, handler, PAPERS } = require('./_lib');

const DAILY_JOB_LIMIT = parseInt(process.env.DAILY_JOB_LIMIT, 10) || 100;
const FRAME_IDS = ['polaroid', 'instax_mini', 'instax_square', 'passport', 'grid4'];
const IMG_PATH = /^[0-9a-f-]{36}\.(jpg|jpeg|png|webp|gif|tif|tiff)$/;

module.exports = handler('POST', async (req, res) => {
  if (!guard(req, res)) return;
  const b = req.body || {};

  if (!/^[0-9a-f-]{36}\.[a-z0-9]{2,5}$/.test(String(b.path || ''))) {
    return res.status(400).json({ error: 'Invalid file.' });
  }

  // limit abuse: max jobs in the last 24h
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await sb.from('jobs').select('id', { count: 'exact', head: true }).gte('created_at', since);
  if ((count || 0) >= DAILY_JOB_LIMIT) return res.status(429).json({ error: 'Daily print limit reached. Try tomorrow.' });

  // consume the payment exactly once
  const { data: pay } = await sb.from('payments')
    .update({ used: true })
    .eq('id', String(b.paymentId || ''))
    .eq('used', false)
    .select('id');
  if (!pay || !pay.length) return res.status(402).json({ error: 'Payment not completed.' });

  const ext = b.path.slice(b.path.lastIndexOf('.')).toLowerCase();
  const isImg = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.tif', '.tiff'].includes(ext);
  const frame = isImg && FRAME_IDS.includes(b.frame) ? b.frame : 'none';

  // photo sheet made in the editor: several photos, each at an x,y position (mm)
  let layout = null;
  if (frame !== 'none' && b.layout && Array.isArray(b.layout.items)) {
    const items = b.layout.items.slice(0, 40)
      .map((i) => ({
        path: String((i && i.path) || ''),
        frame: FRAME_IDS.includes(i && i.frame) ? i.frame : frame,
        x: Math.round((Number(i && i.x) || 0) * 100) / 100,
        y: Math.round((Number(i && i.y) || 0) * 100) / 100,
      }))
      .filter((i) => IMG_PATH.test(i.path));
      if (items.length) layout = { landscape: !!b.layout.landscape, fit: b.layout.fit === 'fill' ? 'fill' : 'fit', items };
  }

  const options = {
    mode: frame !== 'none' || b.mode === 'photo' ? 'photo' : 'doc',
    frame,
    layout, // null for a normal print
    copies: Math.max(1, Math.min(frame !== 'none' && !layout ? 40 : 20, parseInt(b.copies, 10) || 1)),
    color: b.color !== false,
    paper: PAPERS.includes(b.paper) ? b.paper : 'A4',
    fit: b.fit === 'fill' ? 'fill' : 'fit',
    pages: /^[0-9,\- ]{0,30}$/.test(b.pages || '') ? String(b.pages || '').replace(/\s/g, '') : '',
  };

  const { data: job, error } = await sb.from('jobs').insert({
    file_path: b.path,
    orig_name: layout ? `Photo sheet (${layout.items.length} photos)` : String(b.name || '').slice(0, 120),
    kind: isImg ? 'image' : 'doc',
    options,
  }).select('id').single();
  if (error) throw error;
  res.json({ jobId: job.id });
});