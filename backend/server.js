require('dotenv').config({ quiet: true });
const express = require('express');
const http = require('http');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('path');

if(!process.env.JWT_SECRET){
  console.error('Missing JWT_SECRET in environment. Set it in your .env file before starting the server.');
  process.exit(1);
}

const authRoutes = require('./routes/auth.routes');
const menuRoutes = require('./routes/menu.routes');
const orderRoutes = require('./routes/orders.routes');
const reservationRoutes = require('./routes/reservations.routes');
const infoRoutes = require('./routes/info.routes');
const qrRoutes = require('./routes/qr.routes');
const assistantRoutes = require('./routes/assistant.routes');
const analyticsRoutes = require('./routes/analytics.routes');
const { router: paymentsRoutes, webhookHandler: stripeWebhookHandler } = require('./routes/payments.routes');
const db = require('./db');
const ws = require('./ws');

const app = express();

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: process.env.ALLOWED_ORIGIN || '*' }));
app.use(morgan('tiny'));

// Stripe webhook must be mounted BEFORE express.json() with a raw body parser -
// Stripe's signature check needs the exact original bytes, not re-serialized JSON.
app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), stripeWebhookHandler);

app.use(express.json());

app.use('/api/auth', authRoutes);
app.use('/api/menu', menuRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/reservations', reservationRoutes);
app.use('/api', infoRoutes);
app.use('/api/qr', qrRoutes);
app.use('/api/assistant', assistantRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/payments', paymentsRoutes);

app.get('/api/health', (req, res) => res.json({ ok: true }));

const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');
app.use(express.static(FRONTEND_DIR));
app.get('/*splat', (req, res) => {
  res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our end.' });
});

const PORT = process.env.PORT || 3000;
const server = http.createServer(app);
ws.init(server);

db.init()
  .then(() => {
    server.listen(PORT, () => console.log(`Tavola backend running on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error('Failed to connect to the database. Is PostgreSQL running and DATABASE_URL correct?');
    console.error(err.message);
    process.exit(1);
  });
