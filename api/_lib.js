const { createClient } = require('@supabase/supabase-js');

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false },
});

const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.tif', '.tiff'];
const DOC_EXT = ['.pdf', '.doc', '.docx', '.odt', '.rtf', '.txt', '.ppt', '.pptx', '.xls', '.xlsx'];
const ALLOWED = [...IMAGE_EXT, ...DOC_EXT];
const PAPERS = ['A4', 'Letter', '4x6', '5x7'];

// Optional PIN. Set ACCESS_CODE in Vercel to require it.
function guard(req, res) {
  const code = process.env.ACCESS_CODE || '';
  if (code && (req.headers['x-access-code'] || '') !== code) {
    res.status(401).json({ error: 'Wrong or missing access code.' });
    return false;
  }
  return true;
}

function handler(method, fn) {
  return async (req, res) => {
    if (req.method !== method) return res.status(405).json({ error: 'Method not allowed' });
    try {
      await fn(req, res);
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: e.message || 'Server error' });
    }
  };
}

module.exports = { sb, guard, handler, IMAGE_EXT, DOC_EXT, ALLOWED, PAPERS };
