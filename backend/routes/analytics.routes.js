const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/summary', requireAuth, async (req, res, next) => {
  try{
    res.json(await db.getAnalyticsSummary());
  }catch(err){ next(err); }
});

module.exports = router;
