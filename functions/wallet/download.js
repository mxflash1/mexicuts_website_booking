'use strict';
const { createActionToken, verifyActionToken, deriveAuthenticationToken } = require('./security');

// Separate signing context prevents booking action tokens authorizing downloads.
function downloadSecret(secret) { return deriveAuthenticationToken('wallet-download-v1', secret); }

function createDownloadHandler({ requireUser, getEnrollment, isInstalled, sendPass, getSecret, now = Date.now }) {
  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Content-Type-Options', 'nosniff');
    if (req.method === 'OPTIONS') return res.status(204).send('');
    if (req.method !== 'GET') return res.status(405).send('Method not allowed');
    try {
      let uid;
      if (req.query.ticket !== undefined) {
        try {
          const payload = verifyActionToken(req.query.ticket, downloadSecret(getSecret()), now());
          if (payload.action !== 'download' || typeof payload.clientId !== 'string' || !payload.clientId) throw Error();
          uid = payload.clientId;
        } catch { return res.status(401).json({ error: 'This download link is invalid or expired. Return to MexiCuts and try again.' }); }
      } else {
        uid = (await requireUser(req)).uid;
      }
      const enrollment = await getEnrollment(uid);
      if (req.query.status === '1' && req.query.ticket === undefined) {
        return res.json({ enabled: enrollment.enabled === true, installed: enrollment.enabled === true ? await isInstalled(uid) : false, promptVersion: enrollment.promptVersion || 0 });
      }
      // Recheck enrollment when redeeming a ticket, including after revocation.
      if (enrollment.enabled !== true) return res.status(403).json({ error: 'A loyalty card invitation is not enabled for this account.' });
      if (req.query.prepare === '1' && req.query.ticket === undefined) {
        const token = createActionToken({ clientId: uid, action: 'download', exp: Math.floor(now() / 1000) + 120 }, downloadSecret(getSecret()));
        return res.json({ token });
      }
      return await sendPass(res, uid);
    } catch (error) {
      console.error('downloadWalletPass failed:', error.message);
      const status = error.message === 'CLIENT_NOT_FOUND' ? 404 : error.message === 'UNAUTHENTICATED' ? 401 : 500;
      return res.status(status).json({ error: status === 500 ? 'Could not prepare your card. Try again.' : error.message });
    }
  };
}
module.exports = { createDownloadHandler };
