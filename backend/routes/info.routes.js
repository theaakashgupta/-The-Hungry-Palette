const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/info', async (req, res, next) => {
  try{ res.json(await db.getInfo()); }
  catch(err){ next(err); }
});

router.put('/info', requireAuth, async (req, res, next) => {
  try{ res.json(await db.setInfo(req.body || {})); }
  catch(err){ next(err); }
});

router.get('/faq', async (req, res, next) => {
  try{ res.json(await db.getFaqs()); }
  catch(err){ next(err); }
});

router.post('/faq', requireAuth, async (req, res, next) => {
  try{
    const { question, answer } = req.body || {};
    if(!question || !answer) return res.status(400).json({ error: 'Question and answer are required.' });
    res.status(201).json(await db.createFaq(question, answer));
  }catch(err){ next(err); }
});

router.delete('/faq/:id', requireAuth, async (req, res, next) => {
  try{
    const deleted = await db.deleteFaq(req.params.id);
    if(!deleted) return res.status(404).json({ error: 'FAQ entry not found.' });
    res.json({ deleted: true });
  }catch(err){ next(err); }
});

module.exports = router;
