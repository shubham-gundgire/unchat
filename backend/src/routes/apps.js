/**
 * The capabilities an app on the live board calls by itself (see services/appTools.js).
 *
 * Signed-in people only: every call is a paid model or search request, so a
 * shared page opened by a visitor cannot spend the owner's budget. Two limits
 * per person, both settings: a burst limit per minute and a daily cap.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { requireAuth } = require('../middleware/auth');
const { runAppTool, APP_TOOL_NAMES } = require('../services/appTools');

const router = express.Router();
router.use(requireAuth);

const byUser = (req) => `user:${req.user?.id || 'none'}`;
const perMinute = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.APP_TOOL_RATE_PER_MIN) || 30,
  keyGenerator: byUser,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'This app is asking very quickly. Wait a minute and try again.' },
});
const perDay = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  max: Number(process.env.APP_TOOL_DAILY_LIMIT) || 500,
  keyGenerator: byUser,
  standardHeaders: false,
  legacyHeaders: false,
  message: { error: 'The daily limit for app requests is reached. It resets within 24 hours.' },
});

router.post('/tools/:name', perMinute, perDay, async (req, res) => {
  const name = String(req.params.name || '');
  if (!APP_TOOL_NAMES.includes(name)) return res.status(404).json({ error: `There is no app tool called ${name}` });
  const started = Date.now();
  try {
    const result = await runAppTool(name, req.body?.args, req.user.id);
    console.log(`[app-tool] ${name} ok in ${Date.now() - started} ms`);
    res.json({ result });
  } catch (err) {
    console.error(`[app-tool] ${name} failed in ${Date.now() - started} ms:`, err.message);
    res.status(400).json({ error: err.message || 'The request failed' });
  }
});

module.exports = router;
