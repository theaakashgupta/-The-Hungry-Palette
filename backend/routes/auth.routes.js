const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const db = require('../db');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: 'Too many login attempts. Try again later.' }
});

router.post('/login', loginLimiter, async (req, res, next) => {
  try{
    const { email, password } = req.body || {};
    if(!email || !password){
      return res.status(400).json({ error: 'Enter an email and password.' });
    }
    const user = await db.getStaffByEmail(email);
    if(!user || !bcrypt.compareSync(password, user.passwordHash)){
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }
    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '12h' }
    );
    res.json({ token, user: { email: user.email, role: user.role } });
  }catch(err){ next(err); }
});

module.exports = router;
