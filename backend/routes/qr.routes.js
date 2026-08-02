const express = require('express');
const QRCode = require('qrcode');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  const count = Math.min(200, Math.max(1, Number(req.query.count) || 1));
  const baseUrl = req.query.baseUrl || `${req.protocol}://${req.get('host')}`;

  try{
    const codes = await Promise.all(
      Array.from({ length: count }, (_, i) => i + 1).map(async (table) => {
        const url = `${baseUrl}/?table=${table}`;
        const dataUrl = await QRCode.toDataURL(url, { width: 240, margin: 1 });
        return { table, url, dataUrl };
      })
    );
    res.json(codes);
  }catch(err){
    res.status(500).json({ error: 'Could not generate QR codes.' });
  }
});

module.exports = router;
