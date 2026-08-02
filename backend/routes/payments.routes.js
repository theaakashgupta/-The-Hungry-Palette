const express = require('express');
const db = require('../db');
const ws = require('../ws');

const router = express.Router();

function getStripe(){
  if(!process.env.STRIPE_SECRET_KEY) return null;
  const Stripe = require('stripe');
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

// Create a Stripe Checkout session for an existing order
router.post('/create-checkout-session', async (req, res, next) => {
  try{
    const stripe = getStripe();
    if(!stripe){
      return res.status(500).json({ error: 'Payments are not configured. Set STRIPE_SECRET_KEY on the server.' });
    }
    const { orderId } = req.body || {};
    if(!orderId) return res.status(400).json({ error: 'orderId is required.' });

    const order = await db.getOrderById(orderId);
    if(!order) return res.status(404).json({ error: 'Order not found.' });
    if(order.paid) return res.status(400).json({ error: 'This order is already paid.' });

    const baseUrl = process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: order.items.map(item => ({
        price_data: {
          currency: process.env.CURRENCY || 'usd',
          product_data: { name: item.name },
          unit_amount: Math.round(item.price * 100)
        },
        quantity: item.qty
      })),
      success_url: `${baseUrl}/?table=${order.tableNumber}&paid=1`,
      cancel_url: `${baseUrl}/?table=${order.tableNumber}&paid=0`,
      metadata: { orderId: String(order.id) }
    });

    await db.setOrderStripeSession(order.id, session.id);
    res.json({ url: session.url });
  }catch(err){ next(err); }
});

// Exported separately: server.js mounts this at /api/payments/webhook with
// express.raw() BEFORE the global express.json() middleware, because Stripe's
// signature verification needs the exact raw request bytes, not parsed JSON.
async function webhookHandler(req, res){
  const stripe = getStripe();
  if(!stripe){
    return res.status(500).json({ error: 'Payments are not configured.' });
  }

  let event;
  try{
    const signature = req.headers['stripe-signature'];
    if(process.env.STRIPE_WEBHOOK_SECRET){
      event = stripe.webhooks.constructEvent(req.body, signature, process.env.STRIPE_WEBHOOK_SECRET);
    }else{
      // No webhook secret configured (e.g. local dev without `stripe listen`) - trust the payload as-is.
      // Always set STRIPE_WEBHOOK_SECRET in production so Stripe's signature is actually verified.
      event = JSON.parse(req.body.toString());
    }
  }catch(err){
    console.error('Stripe webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if(event.type === 'checkout.session.completed'){
    const session = event.data.object;
    const order = await db.markOrderPaidBySessionId(session.id);
    if(order) ws.broadcast('order:updated', order);
  }

  res.json({ received: true });
}

module.exports = { router, webhookHandler };
