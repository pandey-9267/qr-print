const { sb, guard, handler } = require('./_lib');

// MOCK PAYMENT: always records a paid ₹0.00 payment.
// To charge real money later, replace only this file (e.g. Razorpay order + signature check).
module.exports = handler('POST', async (req, res) => {
  if (!guard(req, res)) return;
  const { data, error } = await sb.from('payments').insert({ amount: 0 }).select('id').single();
  if (error) throw error;
  res.json({ paymentId: data.id, amount: 0, status: 'paid' });
});
