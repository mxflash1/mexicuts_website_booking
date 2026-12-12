'use strict';

// Protect every privileged HTTP handler before it can read data or cause effects.
// Public invocation permits Firebase ID-token authentication at the application layer.
function createAdminOnRequest(onRequest, getAuth) {
  return (options, handler) => onRequest({ ...options, cors: true }, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') return res.status(204).send('');
    const match = String(req.headers.authorization || '').match(/^Bearer\s+(\S+)$/);
    if (!match) return res.status(401).json({ success: false, message: 'Sign in required' });
    let user;
    try { user = await getAuth().verifyIdToken(match[1], true); }
    catch { return res.status(401).json({ success: false, message: 'Sign in again' }); }
    if (user.admin !== true) return res.status(403).json({ success: false, message: 'Admin access required' });
    return handler(req, res);
  });
}
module.exports = { createAdminOnRequest };
