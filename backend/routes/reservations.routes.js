const express = require('express');
const db = require('../db');
const ws = require('../ws');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.post('/', async (req, res, next) => {
  try{
    const { name, phone = '', partySize = 2, date, time } = req.body || {};
    if(!name || !date || !time){
      return res.status(400).json({ error: 'Name, date, and time are required to book.' });
    }
    const reservation = await db.createReservation({ name, phone, partySize, date, time });
    ws.broadcast('reservation:new', reservation);
    res.status(201).json(reservation);
  }catch(err){ next(err); }
});

router.get('/', requireAuth, async (req, res, next) => {
  try{ res.json(await db.getReservations()); }
  catch(err){ next(err); }
});

module.exports = router;
