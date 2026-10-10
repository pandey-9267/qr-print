const crypto = require('crypto');
const { sb, guard, handler, IMAGE_EXT, ALLOWED } = require('./_lib');

// The phone uploads the file directly to Supabase Storage with this one-time token,
// so large photos never pass through the (size-limited) serverless function.
module.exports = handler('POST', async (req, res) => {
  if (!guard(req, res)) return;
  const name = String((req.body || {}).name || '');
  const ext = (name.match(/\.[a-z0-9]+$/i) || [''])[0].toLowerCase();
  if (!ALLOWED.includes(ext)) return res.status(400).json({ error: 'This file type is not supported.' });

  const path = crypto.randomUUID() + ext;
  const { data, error } = await sb.storage.from('uploads').createSignedUploadUrl(path);
  if (error) throw error;
  res.json({ path, token: data.token, kind: IMAGE_EXT.includes(ext) ? 'image' : 'doc' });
});
