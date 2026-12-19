const jwt = require('jsonwebtoken');
const db = require('../db');

const SESSION_COOKIE_NAME = 'forma_session';
function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.trim().length < 32) {
    throw new Error('Set JWT_SECRET to at least 32 random characters before starting the API');
  }
  return secret;
}

async function requireAuth(req, res, next) {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  let payload = null;
  if (token) {
    try {
      payload = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    } catch {
      payload = null;
    }
  }
  if (!payload) {
    return res.status(401).json({ error: token ? 'Invalid or expired session' : 'Authentication required' });
  }

  try {
    const { rows } = await db.query(
      'SELECT id, email, name, avatar_url FROM users WHERE id = $1',
      [payload.sub]
    );
    if (!rows[0]) {
      return res.status(401).json({ error: 'User not found' });
    }
    req.user = rows[0];
    return next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    return res.status(500).json({ error: 'Authentication check failed' });
  }
}

module.exports = { requireAuth, getJwtSecret };
