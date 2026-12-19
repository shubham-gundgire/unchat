require('dotenv').config();
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const db = require('./db');
const authRoutes = require('./routes/auth');
const sessionRoutes = require('./routes/sessions');
const folderRoutes = require('./routes/folders');
const fileRoutes = require('./routes/files');
const chatRoutes = require('./routes/chat');
const designSystemRoutes = require('./routes/designSystems');
const artifactRoutes = require('./routes/artifacts');
const appRoutes = require('./routes/apps');
const shareRoutes = require('./routes/share');
const mediaRoutes = require('./routes/media');

const app = express();
const PORT = process.env.PORT || 4001;
// One or more app origins, comma separated (for example production and a preview).
const FRONTEND_ORIGINS = (process.env.FRONTEND_URL || 'http://localhost:3000')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

// Behind a host's proxy the visitor's address is in X-Forwarded-For. Without
// this every visitor would share one rate limit. TRUST_PROXY is the number of
// proxies in front of the server (1 on most hosts); off when not set.
const trustProxy = Number(process.env.TRUST_PROXY);
if (Number.isInteger(trustProxy) && trustProxy > 0) app.set('trust proxy', trustProxy);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(
  cors({
    origin: FRONTEND_ORIGINS.length === 1 ? FRONTEND_ORIGINS[0] : FRONTEND_ORIGINS,
    credentials: true,
  })
);
// CORS controls response access. Reject cross-origin writes before processing them.
app.use('/api', (req, res, next) => {
  const origin = req.get('origin');
  if (origin && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !FRONTEND_ORIGINS.includes(origin)) {
    return res.status(403).json({ error: 'Untrusted origin' });
  }
  return next();
});
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

// On a development machine every request comes from this computer, so parallel
// test runs would share one limit. Never skipped in production.
const IS_PROD = process.env.NODE_ENV === 'production';
const localDev = (req) => !IS_PROD && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip);
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  skip: localDev,
  standardHeaders: true,
  legacyHeaders: false,
});
// Public pages and their pictures carry their own, tighter limits and are
// readable from any origin (a shared link may be opened from anywhere).
app.use('/api/media', cors(), mediaRoutes);
app.use('/api/share', shareRoutes);
app.use('/api/', apiLimiter);
// Every chat message is at least one model call, so it has its own, tighter
// limit per visitor (CHAT_RATE_PER_MIN, default 20).
const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.CHAT_RATE_PER_MIN) || 20,
  skip: localDev,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'You are sending messages very quickly. Wait a minute and try again.' },
});
app.use('/api/chat', chatLimiter);

app.use('/api/auth', authRoutes);
app.use('/api/sessions', sessionRoutes);
app.use('/api/folders', folderRoutes);
app.use('/api/files', fileRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/design-systems', designSystemRoutes);
app.use('/api/artifacts', artifactRoutes);
app.use('/api/apps', appRoutes);
app.use('/api/starters', require('./routes/starters'));

app.get('/api/health', async (req, res) => {
  try {
    const result = await db.query(
      'SELECT NOW() AS now'
    );
    res.json({
      status: 'ok',
      timestamp: result.rows[0].now,
    });
  } catch (err) {
    console.error('[health] database check failed:', err.message);
    res.status(500).json({ status: 'error', message: 'Database connection failed' });
  }
});

async function start() {
  try {
    require('./middleware/auth').getJwtSecret();
    if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL before starting the API');
    await db.initDb();
    console.log('Database schema initialized');
  } catch (err) {
    console.error('API startup failed:', err.code || err.message);
    process.exit(1);
  }

  const server = app.listen(PORT, (err) => {
    if (err) {
      console.error('Failed to start backend server:', err);
      process.exit(1);
    }
    console.log(`Backend server running on http://localhost:${PORT}`);
  });

  // A deploy sends SIGTERM. Stop taking new requests but let answers that are
  // streaming finish (up to SHUTDOWN_GRACE_MS), then close the database pool.
  let stopping = false;
  const shutdown = (signal) => {
    if (stopping) return;
    stopping = true;
    const grace = Number(process.env.SHUTDOWN_GRACE_MS) || 25000;
    console.log(`[shutdown] ${signal}: finishing open requests (up to ${grace} ms)`);
    server.close(async () => {
      try { await db.pool?.end?.(); } catch { /* already closed */ }
      console.log('[shutdown] done');
      process.exit(0);
    });
    server.closeIdleConnections?.();
    setTimeout(() => {
      console.warn('[shutdown] grace period over, closing remaining connections');
      server.closeAllConnections?.();
      process.exit(0);
    }, grace).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

// A stray rejected promise must be seen in the logs, not take the server down
// in the middle of other people's answers.
process.on('unhandledRejection', (reason) => {
  console.error('[process] unhandled rejection:', reason instanceof Error ? reason.stack : reason);
});

start();
