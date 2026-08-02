// Imports (or re-imports) backend/data/menu.json into the menu_items table.
// Safe to run against an already-populated database: it clears existing
// menu items first, so running this twice won't create duplicates.
//
// Usage (from the backend/ folder, with your .env already set up):
//   node scripts/import-menu.js
//
// To import a different file, pass its path:
//   node scripts/import-menu.js path/to/other-menu.json

require('dotenv').config({ quiet: true });
const path = require('path');
const db = require('../db');

async function main(){
  const filePath = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(__dirname, '..', 'data', 'menu.json');

  console.log(`Importing menu from: ${filePath}`);
  console.log('This will DELETE all existing menu items and replace them.');

  await db.clearMenu();
  const count = await db.importMenuFromFile(filePath);

  console.log(`Done. Imported ${count} menu items.`);
  process.exit(0);
}

main().catch(err => {
  console.error('Import failed:', err.message);
  process.exit(1);
});
