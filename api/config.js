const { sb, handler } = require('./_lib');

module.exports = handler('GET', async (req, res) => {
  const { data } = await sb.from('agent').select('last_seen').eq('id', 1).maybeSingle();
  const online = !!data && Date.now() - new Date(data.last_seen).getTime() < 60 * 1000;
  res.json({
    needsCode: !!process.env.ACCESS_CODE,
    supabaseUrl: process.env.SUPABASE_URL,
    anonKey: process.env.SUPABASE_ANON_KEY,
    printerOnline: online,
    maxMb: 25,
  });
});
