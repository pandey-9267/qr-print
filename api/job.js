const { sb, guard, handler } = require('./_lib');

module.exports = handler('GET', async (req, res) => {
  if (!guard(req, res)) return;
  const id = String(req.query.id || '');
  if (!/^[0-9a-f-]{36}$/.test(id)) return res.status(400).json({ error: 'Bad job id' });
  const { data } = await sb.from('jobs').select('status,message').eq('id', id).maybeSingle();
  if (!data) return res.status(404).json({ error: 'Unknown job' });
  res.json(data);
});
