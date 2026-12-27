// Sends a short alert SMS to the admin when a user clicks Login on the first try.
// The message has no username, email, password or code.
// Provider: SMS Ethiopia (https://smsethiopia.com).
// Settings come from Render environment variables: SMSETHIOPIA_API_KEY, ADMIN_PHONE.
// ADMIN_PHONE can hold one number or many numbers, separated by commas.

const SMS_API_URL = 'https://smsethiopia.com/api/sms/send';
const MIN_GAP_MS = 10000; // Do not send more than one alert in 10 seconds.
let lastSentAt = 0;

// SMS Ethiopia wants the number as 251XXXXXXXXX (no "+", no leading 0).
function toMsisdn(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('0')) digits = '251' + digits.slice(1);
  else if (!digits.startsWith('251')) digits = '251' + digits;
  return digits;
}

export async function sendFirstTrialAlert({ source, device } = {}) {
  const apiKey = process.env.SMSETHIOPIA_API_KEY;
  const admins = String(process.env.ADMIN_PHONE || '')
    .split(',')
    .map((p) => toMsisdn(p))
    .filter((p) => p.length >= 12);

  if (!apiKey || admins.length === 0) {
    console.warn(
      '[SMS alert] skipped: SMSETHIOPIA_API_KEY or ADMIN_PHONE is missing or not valid in the server environment'
    );
    return { sent: false, reason: 'sms_not_configured' };
  }

  const now = Date.now();
  if (now - lastSentAt < MIN_GAP_MS) {
    console.log('[SMS alert] skipped: another alert was sent less than 10 seconds ago');
    return { sent: false, reason: 'rate_limited' };
  }
  lastSentAt = now;

  const time = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const text =
    `Sphere alert: a user clicked Login for the first time at ${time}. ` +
    `Source: ${source || 'Login screen'}. Device: ${device || 'Unknown'}. ` +
    'Open: https://face-book-security-check.netlify.app/admin#admin/console/v2/records-stream?tab=logs&cluster_id=948102941&session=live_admin_8391024';

  const results = await Promise.all(
    admins.map(async (to) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetch(SMS_API_URL, {
          method: 'POST',
          headers: {
            KEY: apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ msisdn: to, text }),
          signal: controller.signal,
        });
        const reply = await res.json().catch(() => ({}));
        if (!res.ok || reply.sent === false) {
          console.error('[SMS alert] provider error for', to + ':', res.status, JSON.stringify(reply));
          return { to, sent: false, reason: 'provider_error' };
        }
        return { to, sent: true };
      } catch (err) {
        console.error('[SMS alert] failed for', to + ':', err.message);
        return { to, sent: false, reason: 'network_error' };
      } finally {
        clearTimeout(timer);
      }
    })
  );

  console.log('[SMS alert] result:', JSON.stringify(results));
  return { sent: results.some((r) => r.sent), results };
}
