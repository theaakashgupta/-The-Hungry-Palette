const express = require('express');
const db = require('../db');
const ws = require('../ws');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.post('/', async (req, res, next) => {
  try{
    const { tableNumber, items } = req.body || {};
    if(!tableNumber || !Array.isArray(items) || items.length === 0){
      return res.status(400).json({ error: 'A table number and at least one item are required.' });
    }

    const lineItems = [];
    let total = 0;
    for(const { name, qty } of items){
      const menuItem = await db.getMenuItemByName(name);
      if(!menuItem || menuItem.soldOut){
        return res.status(400).json({ error: `${name} isn't available right now.` });
      }
      const quantity = Math.max(1, Number(qty) || 1);
      if(menuItem.trackInventory && quantity > menuItem.stock){
        return res.status(400).json({ error: `Only ${menuItem.stock} of ${name} left.` });
      }
      total += menuItem.effectivePrice * quantity;
      lineItems.push({ menuItemId: menuItem.id, name: menuItem.name, qty: quantity, price: menuItem.effectivePrice });
    }

    const order = await db.createOrder(tableNumber, lineItems, total);
    ws.broadcast('order:new', order);

    // Broadcast fresh stock levels for any tracked items in this order
    for(const li of lineItems){
      const updated = await db.getMenuItemById(li.menuItemId);
      if(updated && updated.trackInventory) ws.broadcast('menu:updated', updated);
    }

    res.status(201).json(order);
  }catch(err){ next(err); }
});

router.get('/', requireAuth, async (req, res, next) => {
  try{ res.json(await db.getOrders()); }
  catch(err){ next(err); }
});

router.patch('/:id/status', requireAuth, async (req, res, next) => {
  try{
    const { status } = req.body || {};
    const allowed = ['Preparing', 'Ready', 'Served'];
    if(!allowed.includes(status)){
      return res.status(400).json({ error: 'Status must be one of Preparing, Ready, Served.' });
    }
    const order = await db.updateOrderStatus(req.params.id, status);
    if(!order) return res.status(404).json({ error: 'Order not found.' });
    ws.broadcast('order:updated', order);
    res.json(order);
  }catch(err){ next(err); }
});

module.exports = router;
