// Pure helpers for payments (no DB). Razorpay webhook signature = HMAC-SHA256(rawBody, webhookSecret), hex.
import crypto from 'crypto';
export function signBody(raw, secret){ return crypto.createHmac('sha256', secret).update(raw).digest('hex'); }
export function verifyWebhook(raw, signature, secret){
  if(!secret || !signature) return false;
  const a = Buffer.from(signBody(raw, secret)), b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
export const rupees = p => '₹' + (p/100).toLocaleString('en-IN',{minimumFractionDigits:0,maximumFractionDigits:2});
