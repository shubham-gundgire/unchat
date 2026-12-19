const crypto = require('crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const db = require('../db');

const { getJwtSecret } = require('../middleware/auth');

const router = express.Router();

const SESSION_COOKIE_NAME = 'forma_session';
const STATE_COOKIE_NAME = 'forma_oauth_state';
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
// When a valid session has less than this left, issue a fresh 7-day one (rolling session).
const SESSION_RENEW_THRESHOLD_SECONDS = 3 * 24 * 60 * 60; // 3 days
const IS_PROD = process.env.NODE_ENV === 'production';

function getFrontendUrl() {
  // FRONTEND_URL may list several origins (comma separated); sign-in returns to the first.
  return (process.env.FRONTEND_URL || 'http://localhost:3000').split(',')[0].trim().replace(/\/+$/, '');
}

function getCallbackUrl() {
  return (
    process.env.GOOGLE_CALLBACK_URL ||
    `http://localhost:${process.env.PORT || 4001}/api/auth/google/callback`
  );
}

function isGoogleConfigured() {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_ID.trim() &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.GOOGLE_CLIENT_SECRET.trim()
  );
}

// Shared cookie options so set and clear always match.
// When the app and the API are served from different sites (COOKIE_SAMESITE=none),
// the browser only sends the cookie if it is also marked secure.
const SAME_SITE = ['lax', 'strict', 'none'].includes(process.env.COOKIE_SAMESITE)
  ? process.env.COOKIE_SAMESITE
  : 'lax';
const baseCookieOptions = {
  httpOnly: true,
  sameSite: SAME_SITE,
  secure: IS_PROD || SAME_SITE === 'none',
  path: '/',
};

function setSessionCookie(res, user) {
  const token = jwt.sign({ sub: user.id, email: user.email }, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: SESSION_TTL_SECONDS,
  });
  res.cookie(SESSION_COOKIE_NAME, token, {
    ...baseCookieOptions,
    maxAge: SESSION_TTL_SECONDS * 1000,
  });
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE_NAME, baseCookieOptions);
}

function noStore(res) {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
}

// Check whether Google OAuth credentials are configured
router.get('/status', (req, res) => {
  res.json({ googleConfigured: isGoogleConfigured() });
});

// Step 1: Redirect user to Google OAuth consent screen
router.get('/google', (req, res) => {
  if (!isGoogleConfigured()) {
    return res.redirect(`${getFrontendUrl()}/?error=oauth_not_configured`);
  }

  const state = crypto.randomBytes(24).toString('hex');

  res.cookie(STATE_COOKIE_NAME, state, {
    ...baseCookieOptions,
    maxAge: 10 * 60 * 1000, // 10 minutes
  });

  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID.trim(),
    redirect_uri: getCallbackUrl(),
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account',
    state,
  });

  return res.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  );
});

// Step 2: Handle Google OAuth callback
router.get('/google/callback', async (req, res) => {
  const { code, state, error } = req.query;
  const savedState = req.cookies[STATE_COOKIE_NAME];

  res.clearCookie(STATE_COOKIE_NAME, baseCookieOptions);

  if (error) {
    return res.redirect(
      `${getFrontendUrl()}/?error=${encodeURIComponent(String(error))}`
    );
  }

  const stateValid =
    typeof state === 'string' &&
    typeof savedState === 'string' &&
    Buffer.byteLength(state) === Buffer.byteLength(savedState) &&
    crypto.timingSafeEqual(Buffer.from(state), Buffer.from(savedState));

  if (!code || !stateValid) {
    return res.redirect(`${getFrontendUrl()}/?error=invalid_oauth_state`);
  }

  if (!isGoogleConfigured()) {
    return res.redirect(`${getFrontendUrl()}/?error=oauth_not_configured`);
  }

  try {
    // Exchange authorization code for tokens
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: process.env.GOOGLE_CLIENT_ID.trim(),
        client_secret: process.env.GOOGLE_CLIENT_SECRET.trim(),
        redirect_uri: getCallbackUrl(),
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenRes.ok) {
      console.error('Google token exchange failed');
      return res.redirect(`${getFrontendUrl()}/?error=token_exchange_failed`);
    }

    const tokenData = await tokenRes.json();

    // Fetch user info from Google
    const userInfoRes = await fetch(
      'https://www.googleapis.com/oauth2/v3/userinfo',
      { headers: { Authorization: `Bearer ${tokenData.access_token}` } }
    );

    if (!userInfoRes.ok) {
      console.error('Google userinfo fetch failed');
      return res.redirect(`${getFrontendUrl()}/?error=userinfo_failed`);
    }

    const profile = await userInfoRes.json();

    if (!profile.sub || !profile.email || profile.email_verified !== true) {
      return res.redirect(`${getFrontendUrl()}/?error=auth_failed`);
    }

    // Upsert user in PostgreSQL
    const { rows } = await db.query(
      `
        INSERT INTO users (google_id, email, name, avatar_url)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (google_id)
        DO UPDATE SET
          email = EXCLUDED.email,
          name = EXCLUDED.name,
          avatar_url = EXCLUDED.avatar_url,
          updated_at = NOW()
        RETURNING id, email
      `,
      [profile.sub, profile.email, profile.name || null, profile.picture || null]
    );

    setSessionCookie(res, rows[0]);
    return res.redirect(`${getFrontendUrl()}/chat`);
  } catch (err) {
    console.error('OAuth callback error:', err);
    return res.redirect(`${getFrontendUrl()}/?error=auth_failed`);
  }
});

// Get current logged-in user (also renews the session when it is getting close to expiry)
router.get('/me', async (req, res) => {
  noStore(res);

  const token = req.cookies[SESSION_COOKIE_NAME];
  let payload = null;
  if (token) {
    try {
      payload = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    } catch {
      payload = null;
    }
  }
  if (!payload) {
    // Missing, expired, tampered, or signed with an old secret
    if (token) clearSessionCookie(res);
    return res.status(401).json({ user: null });
  }

  try {
    const { rows } = await db.query(
      'SELECT id, email, name, avatar_url, created_at FROM users WHERE id = $1',
      [payload.sub]
    );

    if (!rows[0]) {
      clearSessionCookie(res);
      return res.status(401).json({ user: null });
    }

    const secondsLeft = payload.exp - Math.floor(Date.now() / 1000);
    if (secondsLeft < SESSION_RENEW_THRESHOLD_SECONDS) {
      setSessionCookie(res, rows[0]);
    }

    return res.json({ user: rows[0] });
  } catch (err) {
    console.error('Session lookup failed:', err);
    return res.status(500).json({ user: null });
  }
});

// Logout
router.post('/logout', (req, res) => {
  noStore(res);
  clearSessionCookie(res);
  return res.json({ ok: true });
});

module.exports = router;
