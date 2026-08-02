const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

if(!process.env.DATABASE_URL){
  console.error('Missing DATABASE_URL in environment. Set it in your .env file before starting the server.');
  process.exit(1);
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL error on idle client', err);
});

async function query(text, params){
  return pool.query(text, params);
}

// Maps the uploaded menu.json shape (name/category/price/discountPrice/rating/
// reviews/veg/bestSeller/preparationTime/calories/ingredients/image/available)
// into this schema's columns. Used both by first-run seeding and by
// scripts/import-menu.js for re-importing into an already-running database.
async function importMenuFromFile(filePath){
  const items = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const insert = `INSERT INTO menu_items
      (name, description, price, category, tags, sold_out,
       discount_price, rating, reviews, veg, best_seller, prep_time, calories, ingredients, image_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`;
  for(const item of items){
    await query(insert, [
      item.name,
      item.description || '',
      item.price,
      item.category,
      JSON.stringify([]),
      item.available === false,
      item.discountPrice ?? null,
      item.rating ?? null,
      item.reviews ?? 0,
      item.veg ?? null,
      !!item.bestSeller,
      item.preparationTime || null,
      item.calories ?? null,
      JSON.stringify(item.ingredients || []),
      item.image || null
    ]);
  }
  return items.length;
}

// ---- Schema + seed ----
async function init(){
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await query(schema);
  await seedIfEmpty();
}

async function seedIfEmpty(){
  const { rows: staffRows } = await query('SELECT COUNT(*)::int AS c FROM staff_users');
  if(staffRows[0].c === 0){
    const email = process.env.SEED_ADMIN_EMAIL || 'admin@tavola.com';
    const password = process.env.SEED_ADMIN_PASSWORD || 'admin123';
    const hash = bcrypt.hashSync(password, 10);
    await query('INSERT INTO staff_users (email, password_hash, role) VALUES ($1, $2, $3)', [email, hash, 'admin']);
    console.log(`Seeded staff account -> email: ${email}  password: ${password}  (change this immediately)`);
  }

  const { rows: menuRows } = await query('SELECT COUNT(*)::int AS c FROM menu_items');
  if(menuRows[0].c === 0){
    const menuFile = path.join(__dirname, 'data', 'menu.json');
    if(fs.existsSync(menuFile)){
      const count = await importMenuFromFile(menuFile);
      console.log(`Seeded menu from data/menu.json (${count} items)`);
    }else{
      console.log('No backend/data/menu.json found - starting with an empty menu. Add items from the Staff dashboard, or add that file and re-run.');
    }
  }

  const { rows: faqRows } = await query('SELECT COUNT(*)::int AS c FROM faqs');
  if(faqRows[0].c === 0){
    const faqs = [
      ["What are your opening hours?","Tuesday to Sunday, 12:00 to 22:00. Closed Mondays."],
      ["Do you offer delivery?","Dine-in and takeaway only right now. No delivery."],
      ["How do I get there and is there parking?","14 Fig Lane, Riverside. Free lot behind the building, available after 5pm."],
      ["What's the wifi?","Network Tavola-Guest, password buonappetito."],
      ["Do you cater to allergies?","Tell your server about any allergy — most dishes can be adapted to gluten-free or dairy-free."],
      ["What payment methods do you accept?","Cards, UPI, and cash accepted. We don't take Amex."]
    ];
    for(const [q, a] of faqs){
      await query('INSERT INTO faqs (question, answer) VALUES ($1, $2)', [q, a]);
    }
  }

  const { rows: infoRows } = await query('SELECT COUNT(*)::int AS c FROM restaurant_info');
  if(infoRows[0].c === 0){
    const info = {
      name: "Tavola",
      tagline: "Neighborhood Italian, since 2016",
      hours: "Tuesday to Sunday, 12:00 to 22:00. Closed Mondays.",
      address: "14 Fig Lane, Riverside",
      wifi: "Network Tavola-Guest, password buonappetito",
      parking: "Free lot behind the building, available after 5pm",
      payment: "Cards, UPI, and cash accepted. We don't take Amex.",
      delivery: "Dine-in and takeaway only right now. No delivery."
    };
    for(const [key, value] of Object.entries(info)){
      await query('INSERT INTO restaurant_info (key, value) VALUES ($1, $2)', [key, value]);
    }
  }
}

// ---- Serialization helpers ----
function serializeMenuItem(row){
  const price = Number(row.price);
  const discountPrice = row.discount_price == null ? null : Number(row.discount_price);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    price,
    discountPrice,
    effectivePrice: discountPrice != null ? discountPrice : price, // what guests actually pay
    category: row.category,
    tags: row.tags || [],
    soldOut: !!row.sold_out,
    trackInventory: !!row.track_inventory,
    stock: row.stock == null ? 0 : row.stock,
    rating: row.rating == null ? null : Number(row.rating),
    reviews: row.reviews == null ? 0 : row.reviews,
    veg: row.veg == null ? null : !!row.veg,
    bestSeller: !!row.best_seller,
    prepTime: row.prep_time || null,
    calories: row.calories == null ? null : row.calories,
    ingredients: row.ingredients || [],
    image: row.image_url || null,
    createdAt: row.created_at
  };
}
function serializeOrder(row, items){
  return {
    id: row.id,
    tableNumber: row.table_number,
    status: row.status,
    total: Number(row.total),
    paid: !!row.paid,
    items: items || [],
    createdAt: row.created_at
  };
}
function serializeReservation(row){
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    partySize: row.party_size,
    date: row.res_date,
    time: row.res_time,
    status: row.status,
    createdAt: row.created_at
  };
}

// ---- Analytics ----
async function getAnalyticsSummary(){
  const [today, week, allTime, topItems, statusCounts] = await Promise.all([
    query(`SELECT COALESCE(SUM(total),0)::float AS revenue, COUNT(*)::int AS orders
           FROM orders WHERE created_at >= CURRENT_DATE`),
    query(`SELECT COALESCE(SUM(total),0)::float AS revenue, COUNT(*)::int AS orders
           FROM orders WHERE created_at >= CURRENT_DATE - INTERVAL '7 days'`),
    query(`SELECT COALESCE(SUM(total),0)::float AS revenue, COUNT(*)::int AS orders,
                  COALESCE(AVG(total),0)::float AS "avgOrderValue"
           FROM orders`),
    query(`SELECT name, SUM(qty)::int AS "totalQty", SUM(qty * price)::float AS revenue
           FROM order_items GROUP BY name ORDER BY "totalQty" DESC LIMIT 5`),
    query(`SELECT status, COUNT(*)::int AS count FROM orders GROUP BY status`)
  ]);

  return {
    today: { revenue: today.rows[0].revenue, orders: today.rows[0].orders },
    last7Days: { revenue: week.rows[0].revenue, orders: week.rows[0].orders },
    allTime: allTime.rows[0],
    topItems: topItems.rows,
    ordersByStatus: Object.fromEntries(statusCounts.rows.map(r => [r.status, r.count]))
  };
}


async function getStaffByEmail(email){
  const { rows } = await query('SELECT * FROM staff_users WHERE email = $1', [email]);
  return rows[0] ? { id: rows[0].id, email: rows[0].email, passwordHash: rows[0].password_hash, role: rows[0].role } : null;
}

// ---- Menu items ----
async function getMenuItems(){
  const { rows } = await query('SELECT * FROM menu_items ORDER BY category, id');
  return rows.map(serializeMenuItem);
}
async function getMenuItemById(id){
  const { rows } = await query('SELECT * FROM menu_items WHERE id = $1', [id]);
  return rows[0] ? serializeMenuItem(rows[0]) : null;
}
async function getMenuItemByName(name){
  const { rows } = await query('SELECT * FROM menu_items WHERE name ILIKE $1', [name]);
  return rows[0] ? serializeMenuItem(rows[0]) : null;
}
async function createMenuItem({
  name, description = '', price, category, tags = [], trackInventory = false, stock = 0,
  discountPrice = null, rating = null, reviews = 0, veg = null, bestSeller = false,
  prepTime = null, calories = null, ingredients = [], image = null
}){
  const { rows } = await query(
    `INSERT INTO menu_items
      (name, description, price, category, tags, track_inventory, stock,
       discount_price, rating, reviews, veg, best_seller, prep_time, calories, ingredients, image_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
    [name, description, price, category, JSON.stringify(tags), trackInventory, stock,
     discountPrice, rating, reviews, veg, bestSeller, prepTime, calories, JSON.stringify(ingredients), image]
  );
  return serializeMenuItem(rows[0]);
}
async function updateMenuItem(id, fields){
  const existing = await getMenuItemById(id);
  if(!existing) return null;
  const merged = { ...existing, ...fields };
  const { rows } = await query(
    `UPDATE menu_items SET
       name=$1, description=$2, price=$3, category=$4, tags=$5, sold_out=$6, track_inventory=$7, stock=$8,
       discount_price=$9, rating=$10, reviews=$11, veg=$12, best_seller=$13, prep_time=$14, calories=$15, ingredients=$16, image_url=$17
     WHERE id=$18 RETURNING *`,
    [merged.name, merged.description, merged.price, merged.category, JSON.stringify(merged.tags), merged.soldOut, merged.trackInventory, merged.stock,
     merged.discountPrice, merged.rating, merged.reviews, merged.veg, merged.bestSeller, merged.prepTime, merged.calories, JSON.stringify(merged.ingredients), merged.image,
     id]
  );
  return serializeMenuItem(rows[0]);
}
async function deleteMenuItem(id){
  const { rowCount } = await query('DELETE FROM menu_items WHERE id = $1', [id]);
  return rowCount > 0;
}

// ---- Orders ----
async function getOrderItems(orderId){
  const { rows } = await query('SELECT id, menu_item_id AS "menuItemId", name, qty, price FROM order_items WHERE order_id = $1', [orderId]);
  return rows.map(r => ({ ...r, price: Number(r.price) }));
}
async function getOrders(){
  const { rows } = await query('SELECT * FROM orders ORDER BY id DESC');
  const orders = [];
  for(const row of rows){
    orders.push(serializeOrder(row, await getOrderItems(row.id)));
  }
  return orders;
}
async function getOrderById(id){
  const { rows } = await query('SELECT * FROM orders WHERE id = $1', [id]);
  if(!rows[0]) return null;
  return serializeOrder(rows[0], await getOrderItems(id));
}
async function createOrder(tableNumber, lineItems, total){
  const client = await pool.connect();
  try{
    await client.query('BEGIN');
    const { rows } = await client.query(
      'INSERT INTO orders (table_number, total) VALUES ($1, $2) RETURNING *',
      [String(tableNumber), total]
    );
    const order = rows[0];
    for(const li of lineItems){
      await client.query(
        'INSERT INTO order_items (order_id, menu_item_id, name, qty, price) VALUES ($1, $2, $3, $4, $5)',
        [order.id, li.menuItemId, li.name, li.qty, li.price]
      );
      // Decrement inventory for tracked items, auto-marking sold out at zero
      const { rows: itemRows } = await client.query('SELECT * FROM menu_items WHERE id = $1 FOR UPDATE', [li.menuItemId]);
      const menuItem = itemRows[0];
      if(menuItem && menuItem.track_inventory){
        const newStock = Math.max(0, menuItem.stock - li.qty);
        await client.query(
          'UPDATE menu_items SET stock = $1, sold_out = $2 WHERE id = $3',
          [newStock, newStock === 0, li.menuItemId]
        );
      }
    }
    await client.query('COMMIT');
    return serializeOrder(order, await getOrderItems(order.id));
  }catch(err){
    await client.query('ROLLBACK');
    throw err;
  }finally{
    client.release();
  }
}
async function updateOrderStatus(id, status){
  const { rows } = await query('UPDATE orders SET status = $1 WHERE id = $2 RETURNING *', [status, id]);
  if(!rows[0]) return null;
  return serializeOrder(rows[0], await getOrderItems(id));
}
async function setOrderStripeSession(id, stripeSessionId){
  const { rows } = await query('UPDATE orders SET stripe_session_id = $1 WHERE id = $2 RETURNING *', [stripeSessionId, id]);
  if(!rows[0]) return null;
  return serializeOrder(rows[0], await getOrderItems(id));
}
async function markOrderPaidBySessionId(stripeSessionId){
  const { rows } = await query('UPDATE orders SET paid = true WHERE stripe_session_id = $1 RETURNING *', [stripeSessionId]);
  if(!rows[0]) return null;
  return serializeOrder(rows[0], await getOrderItems(rows[0].id));
}

// ---- Reservations ----
async function getReservations(){
  const { rows } = await query('SELECT * FROM reservations ORDER BY id DESC');
  return rows.map(serializeReservation);
}
async function createReservation({ name, phone = '', partySize = 2, date, time }){
  const { rows } = await query(
    'INSERT INTO reservations (name, phone, party_size, res_date, res_time) VALUES ($1, $2, $3, $4, $5) RETURNING *',
    [name, phone, partySize, date, time]
  );
  return serializeReservation(rows[0]);
}

// ---- FAQs ----
async function getFaqs(){
  const { rows } = await query('SELECT * FROM faqs ORDER BY id');
  return rows;
}
async function createFaq(question, answer){
  const { rows } = await query('INSERT INTO faqs (question, answer) VALUES ($1, $2) RETURNING *', [question, answer]);
  return rows[0];
}
async function deleteFaq(id){
  const { rowCount } = await query('DELETE FROM faqs WHERE id = $1', [id]);
  return rowCount > 0;
}

// ---- Restaurant info ----
async function getInfo(){
  const { rows } = await query('SELECT * FROM restaurant_info');
  return Object.fromEntries(rows.map(r => [r.key, r.value]));
}
async function setInfo(updates){
  for(const [key, value] of Object.entries(updates)){
    await query(
      'INSERT INTO restaurant_info (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      [key, String(value)]
    );
  }
  return getInfo();
}

async function clearMenu(){
  await query('DELETE FROM menu_items');
}

module.exports = {
  init,
  getStaffByEmail,
  getMenuItems, getMenuItemById, getMenuItemByName, createMenuItem, updateMenuItem, deleteMenuItem,
  getOrders, getOrderById, createOrder, updateOrderStatus, setOrderStripeSession, markOrderPaidBySessionId,
  getReservations, createReservation,
  getFaqs, createFaq, deleteFaq,
  getInfo, setInfo,
  getAnalyticsSummary,
  importMenuFromFile, clearMenu
};
