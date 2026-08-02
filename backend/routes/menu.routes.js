const express = require('express');
const db = require('../db');
const ws = require('../ws');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/', async (req, res, next) => {
  try{ res.json(await db.getMenuItems()); }
  catch(err){ next(err); }
});

router.post('/', requireAuth, async (req, res, next) => {
  try{
    const {
      name, description = '', price, category, tags = [], trackInventory = false, stock = 0,
      discountPrice = null, rating = null, reviews = 0, veg = null, bestSeller = false,
      prepTime = null, calories = null, ingredients = [], image = null
    } = req.body || {};
    if(!name || price == null || !category){
      return res.status(400).json({ error: 'Name, price, and category are required.' });
    }
    const item = await db.createMenuItem({
      name, description, price: Number(price), category, tags, trackInventory: !!trackInventory, stock: Number(stock) || 0,
      discountPrice: discountPrice != null ? Number(discountPrice) : null,
      rating: rating != null ? Number(rating) : null,
      reviews: Number(reviews) || 0,
      veg: veg == null ? null : !!veg,
      bestSeller: !!bestSeller,
      prepTime, calories: calories != null ? Number(calories) : null, ingredients, image
    });
    ws.broadcast('menu:new', item);
    res.status(201).json(item);
  }catch(err){ next(err); }
});

router.put('/:id', requireAuth, async (req, res, next) => {
  try{
    const existing = await db.getMenuItemById(req.params.id);
    if(!existing) return res.status(404).json({ error: 'Menu item not found.' });

    const fields = {};
    const {
      name, description, price, category, tags, soldOut, trackInventory, stock,
      discountPrice, rating, reviews, veg, bestSeller, prepTime, calories, ingredients, image
    } = req.body || {};
    if(name !== undefined) fields.name = name;
    if(description !== undefined) fields.description = description;
    if(price !== undefined) fields.price = Number(price);
    if(category !== undefined) fields.category = category;
    if(tags !== undefined) fields.tags = tags;
    if(soldOut !== undefined) fields.soldOut = !!soldOut;
    if(trackInventory !== undefined) fields.trackInventory = !!trackInventory;
    if(stock !== undefined) fields.stock = Number(stock);
    if(discountPrice !== undefined) fields.discountPrice = discountPrice == null ? null : Number(discountPrice);
    if(rating !== undefined) fields.rating = rating == null ? null : Number(rating);
    if(reviews !== undefined) fields.reviews = Number(reviews);
    if(veg !== undefined) fields.veg = veg == null ? null : !!veg;
    if(bestSeller !== undefined) fields.bestSeller = !!bestSeller;
    if(prepTime !== undefined) fields.prepTime = prepTime;
    if(calories !== undefined) fields.calories = calories == null ? null : Number(calories);
    if(ingredients !== undefined) fields.ingredients = ingredients;
    if(image !== undefined) fields.image = image;

    const item = await db.updateMenuItem(req.params.id, fields);
    ws.broadcast('menu:updated', item);
    res.json(item);
  }catch(err){ next(err); }
});

router.delete('/:id', requireAuth, async (req, res, next) => {
  try{
    const deleted = await db.deleteMenuItem(req.params.id);
    if(!deleted) return res.status(404).json({ error: 'Menu item not found.' });
    res.json({ deleted: true });
  }catch(err){ next(err); }
});

module.exports = router;
