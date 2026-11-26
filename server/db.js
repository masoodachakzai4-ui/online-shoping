import Database from "better-sqlite3";

const initialProducts = [
  {
    name: "Ridge Insulated Bottle",
    category: "Outdoors",
    description: "A double-wall stainless steel bottle that keeps your coffee warm and your water cold, wherever the day takes you.",
    price: 3800,
    image: "https://images.unsplash.com/photo-1602143407151-7111542de6e8?auto=format&fit=crop&w=1000&q=85",
    image_alt: "Stainless steel water bottle on a warm neutral background",
    badge: "Bestseller",
    sort_order: 1,
  },
  {
    name: "Everyday Canvas Tote",
    category: "Carry",
    description: "Room for the market, the library, and everything in between. Cut from heavyweight recycled cotton canvas.",
    price: 3200,
    image: "https://images.unsplash.com/photo-1590874103328-eac38a683ce7?auto=format&fit=crop&w=1000&q=85",
    image_alt: "Minimal canvas tote bag",
    badge: "Responsibly made",
    sort_order: 2,
  },
  {
    name: "Field Notes Journal",
    category: "Desk",
    description: "A lay-flat, tree-free journal with a tactile cloth cover and 160 pages for plans, lists, and half-formed ideas.",
    price: 2400,
    image: "https://images.unsplash.com/photo-1531346878377-a5be20888e57?auto=format&fit=crop&w=1000&q=85",
    image_alt: "Open notebook and pen on a tidy desk",
    badge: null,
    sort_order: 3,
  },
  {
    name: "Sunday Ceramic Cup",
    category: "Home",
    description: "A small-batch stoneware cup with a comfortable handle and a soft, satin glaze. Made for slow mornings.",
    price: 2800,
    image: "https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?auto=format&fit=crop&w=1000&q=85",
    image_alt: "Handmade ceramic coffee cup",
    badge: "Small batch",
    sort_order: 4,
  },
  {
    name: "Trailhead Wool Throw",
    category: "Home",
    description: "A quietly warm layer for cool evenings, woven from naturally insulating wool in a timeless earth-tone check.",
    price: 12800,
    image: "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1000&q=85",
    image_alt: "Soft woven wool throw draped over a chair",
    badge: null,
    sort_order: 5,
  },
  {
    name: "Wayfarer Day Pack",
    category: "Carry",
    description: "A pared-back 18-litre pack with thoughtful pockets, weather-resistant recycled nylon, and an easy everyday fit.",
    price: 9600,
    image: "https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=1000&q=85",
    image_alt: "Everyday hiking backpack",
    badge: "New arrival",
    sort_order: 6,
  },
  {
    name: "Cabin Wool Cap",
    category: "Outdoors",
    description: "A snug merino-wool beanie with a soft ribbed finish, made for crisp mornings and slow walks home.",
    price: 3400,
    image: "https://images.unsplash.com/photo-1576871337632-b9aef4c17ab9?auto=format&fit=crop&w=1000&q=85",
    image_alt: "Warm wool winter cap",
    badge: "Cold-weather essential",
    sort_order: 7,
  },
  {
    name: "Hearth Linen Napkins",
    category: "Home",
    description: "A set of four softened linen napkins with a relaxed woven finish for everyday tables and longer suppers.",
    price: 4600,
    image: "https://images.unsplash.com/photo-1600489000022-c2086d79f9d4?auto=format&fit=crop&w=1000&q=85",
    image_alt: "Neutral linen napkins arranged on a table",
    badge: "Set of four",
    sort_order: 8,
  },
  {
    name: "Pocket Utility Pouch",
    category: "Carry",
    description: "A compact recycled-canvas pouch for cables, pencils, travel essentials, and the little things that need a place.",
    price: 2200,
    image: "https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=1000&q=85",
    image_alt: "Small utility pouch in a warm neutral canvas",
    badge: null,
    sort_order: 9,
  },
  {
    name: "Stoneware Serving Bowl",
    category: "Home",
    description: "A generous hand-glazed serving bowl shaped for shared salads, fruit, bread, and the middle of the table.",
    price: 6800,
    image: "https://images.unsplash.com/photo-1610701596007-11502861dcfa?auto=format&fit=crop&w=1000&q=85",
    image_alt: "Handmade stoneware serving bowl",
    badge: "Small batch",
    sort_order: 10,
  },
  {
    name: "Alpine Camp Blanket",
    category: "Outdoors",
    description: "A water-resistant wool blend blanket that packs neatly for picnics, campsites, and back-seat adventures.",
    price: 8400,
    image: "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1000&q=85",
    image_alt: "Cozy blanket folded beside outdoor gear",
    badge: "New arrival",
    sort_order: 11,
  },
  {
    name: "Brass Desk Clock",
    category: "Desk",
    description: "A quiet, analog desk clock in brushed brass—a simple reminder to leave a little room in the day.",
    price: 5400,
    image: "https://images.unsplash.com/photo-1509048191080-d2984bad6ae5?auto=format&fit=crop&w=1000&q=85",
    image_alt: "Minimal brass desk clock",
    badge: null,
    sort_order: 12,
  },
];

export function createDatabase(path = ":memory:") {
  const db = new Database(path);
  db.pragma("foreign_keys = ON");
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      price INTEGER NOT NULL CHECK (price >= 0),
      image TEXT NOT NULL,
      image_alt TEXT NOT NULL,
      badge TEXT,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS products_active_category ON products(active, category);
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      amount INTEGER NOT NULL CHECK (amount >= 0),
      currency TEXT NOT NULL DEFAULT 'usd',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'cancelled')),
      stripe_session_id TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS orders_user_created ON orders(user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id INTEGER REFERENCES products(id),
      product_name TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
      unit_price INTEGER NOT NULL CHECK (unit_price >= 0)
    );
    CREATE TABLE IF NOT EXISTS sessions (
      sid TEXT PRIMARY KEY,
      sess TEXT NOT NULL,
      expired INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expired ON sessions(expired);
    CREATE TABLE IF NOT EXISTS newsletter_subscribers (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const orderColumns = db.prepare("PRAGMA table_info(orders)").all().map((column) => column.name);
  if (!orderColumns.includes("idempotency_key")) {
    db.exec("ALTER TABLE orders ADD COLUMN idempotency_key TEXT");
  }
  if (!orderColumns.includes("stripe_checkout_url")) {
    db.exec("ALTER TABLE orders ADD COLUMN stripe_checkout_url TEXT");
  }
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS orders_idempotency_key ON orders(idempotency_key)
      WHERE idempotency_key IS NOT NULL;
  `);

  const insertProduct = db.prepare(`
    INSERT INTO products (name, category, description, price, image, image_alt, badge, sort_order)
    VALUES (@name, @category, @description, @price, @image, @image_alt, @badge, @sort_order)
  `);
  const seedMissing = db.transaction((products) => {
    for (const product of products) {
      const existing = db.prepare("SELECT id FROM products WHERE name = ?").get(product.name);
      if (!existing) insertProduct.run(product);
    }
  });
  seedMissing(initialProducts);
  return db;
}
