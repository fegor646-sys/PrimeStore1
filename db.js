const path = require("path");
const Database = require("better-sqlite3");

const { SHOP_SEED } = require("./catalog");
const { EARN_SEED, EARN_GROUP_SEED, DEFAULT_SETTINGS } = require("./rewards");

const db = new Database(path.join(__dirname, "db.sqlite"));
db.pragma("journal_mode = WAL");

/* ------------------------------------------------------------------ */
/* Схема                                                               */
/* ------------------------------------------------------------------ */
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT,
    firstName TEXT,
    lastName TEXT,
    nickname TEXT,
    playerId TEXT,
    registeredAt TEXT,
    balance INTEGER NOT NULL DEFAULT 0,
    totalEarned INTEGER NOT NULL DEFAULT 0,
    totalSpent INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS shop_items (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    subtitle TEXT,
    description TEXT,
    kind TEXT NOT NULL DEFAULT 'simple',
    price INTEGER NOT NULL DEFAULT 0,
    salePrice INTEGER,
    saleStart TEXT,
    saleEnd TEXT,
    image TEXT,
    meta TEXT NOT NULL DEFAULT '{}',
    active INTEGER NOT NULL DEFAULT 1,
    sortOrder INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS earn_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    groupId TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    sortOrder INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS earn_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE,
    groupId TEXT NOT NULL,
    groupTitle TEXT NOT NULL,
    groupOrder INTEGER NOT NULL DEFAULT 0,
    title TEXT NOT NULL,
    amount INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    sortOrder INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId TEXT NOT NULL,
    amount INTEGER NOT NULL,
    reason TEXT NOT NULL,
    refType TEXT,
    refId TEXT,
    adminId TEXT,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId TEXT NOT NULL,
    itemId TEXT NOT NULL,
    itemTitle TEXT NOT NULL,
    variantLabel TEXT,
    quantity INTEGER NOT NULL DEFAULT 1,
    price INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    comment TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS coin_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId TEXT NOT NULL,
    amount INTEGER NOT NULL,
    payAmount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    cardAdminId TEXT,
    cardText TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  -- Журнал дій адміністраторів: хто, кому, що саме зробив.
  -- Пишеться на кожну дію, яка змінює баланс, статус замовлення або заявки,
  -- тож власник клубу завжди бачить, який адмін що видав і кому продав.
  CREATE TABLE IF NOT EXISTS admin_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    adminId TEXT NOT NULL,
    adminName TEXT,
    action TEXT NOT NULL,
    targetUserId TEXT,
    amount INTEGER,
    details TEXT,
    createdAt TEXT NOT NULL
  );

  -- Особисті реквізити адмінів: кожен вказує свою картку, на яку приймає оплату.
  CREATE TABLE IF NOT EXISTS admin_cards (
    adminId TEXT PRIMARY KEY,
    adminName TEXT,
    cardNumber TEXT,
    cardHolder TEXT,
    bank TEXT,
    note TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS achievements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId TEXT NOT NULL,
    category TEXT NOT NULL,
    comment TEXT,
    photo TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    awarded INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_tx_user ON transactions(userId, id DESC);
  CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(userId, id DESC);
  CREATE INDEX IF NOT EXISTS idx_ach_user ON achievements(userId, id DESC);
  CREATE INDEX IF NOT EXISTS idx_log_admin ON admin_log(adminId, id DESC);
  CREATE INDEX IF NOT EXISTS idx_log_target ON admin_log(targetUserId, id DESC);
  CREATE INDEX IF NOT EXISTS idx_coinreq_user ON coin_requests(userId, id DESC);
`);

/* ------------------------------------------------------------------ */
/* Первинне наповнення                                                 */
/* ------------------------------------------------------------------ */
const now = () => new Date().toISOString();

function seedShopIfNeeded() {
  if (db.prepare("SELECT COUNT(*) c FROM shop_items").get().c > 0) return;
  const insert = db.prepare(`
    INSERT INTO shop_items (id, title, subtitle, description, kind, price, image, meta, active, sortOrder, createdAt)
    VALUES (@id, @title, @subtitle, @description, @kind, @price, @image, @meta, 1, @sortOrder, @createdAt)
  `);
  db.transaction((rows) => {
    for (const row of rows) {
      insert.run({
        id: row.id,
        title: row.title,
        subtitle: row.subtitle || null,
        description: row.description || null,
        kind: row.kind || "simple",
        price: row.price,
        image: row.image || null,
        meta: JSON.stringify(row.meta || {}),
        sortOrder: row.sortOrder || 0,
        createdAt: now(),
      });
    }
  })(SHOP_SEED);
  console.log(`[db] Завантажено товарів: ${SHOP_SEED.length}`);
}

function seedEarnRulesIfNeeded() {
  if (db.prepare("SELECT COUNT(*) c FROM earn_rules").get().c > 0) return;
  const insert = db.prepare(`
    INSERT INTO earn_rules (code, groupId, groupTitle, groupOrder, title, amount, valueText, active, sortOrder)
    VALUES (@code, @groupId, @groupTitle, @groupOrder, @title, @amount, @valueText, 1, @sortOrder)
  `);
  db.transaction((rows) => rows.forEach((r) => insert.run({ groupOrder: 0, valueText: "", ...r })))(EARN_SEED);
  console.log(`[db] Завантажено правил нарахування: ${EARN_SEED.length}`);
}

// Екран «Отримати Prime Coin» раніше був захардкоджений у фронтенді.
// Тут одноразово переносимо його вміст у базу, щоб усе редагувалося з адмінки.
// Прапорець у settings гарантує, що правки адміна не затруться при перезапуску.
function migrateEarnScreenOnce() {
  if (db.prepare("SELECT value FROM settings WHERE key = 'earn_screen_v2'").get()) return;

  const insertGroup = db.prepare(
    "INSERT OR IGNORE INTO earn_groups (groupId, title, note, active, sortOrder) VALUES (?, ?, ?, 1, ?)"
  );
  const insertRule = db.prepare(`
    INSERT OR IGNORE INTO earn_rules (code, groupId, groupTitle, groupOrder, title, amount, valueText, active, sortOrder)
    VALUES (@code, @groupId, @groupTitle, @groupOrder, @title, @amount, @valueText, 1, @sortOrder)
  `);

  db.transaction(() => {
    // 1. Розділи зі сіду.
    for (const g of EARN_GROUP_SEED) insertGroup.run(g.groupId, g.title, g.note || "", g.sortOrder || 0);

    // 2. Старі рядки про автонарахування жили в розділі "auto" — розводимо їх
    //    по окремих розділах «рейк» і «депозит».
    db.prepare("UPDATE earn_rules SET groupId = 'rake', groupTitle = ?, groupOrder = 1, valueText = '➡️ 50 PC' WHERE code = 'auto-rake'")
      .run(EARN_GROUP_SEED[0].title);
    db.prepare("UPDATE earn_rules SET groupId = 'deposit', groupTitle = ?, groupOrder = 2, valueText = '➡️ 50 PC' WHERE code = 'auto-deposit'")
      .run(EARN_GROUP_SEED[1].title);
    db.prepare("UPDATE earn_rules SET title = 'Рейк за тиждень — 1 000 грн' WHERE code = 'auto-rake'").run();
    db.prepare("UPDATE earn_rules SET title = 'Депозит — 1 000 грн' WHERE code = 'auto-deposit'").run();

    // 3. Нові рядки сіду (акції тощо) — тільки ті, яких ще немає.
    for (const r of EARN_SEED) insertRule.run({ groupOrder: 0, valueText: "", ...r });

    // 4. Розділи, які лишилися від старих баз і яких немає у сіді.
    for (const row of db.prepare("SELECT DISTINCT groupId, groupTitle, groupOrder FROM earn_rules").all()) {
      insertGroup.run(row.groupId, row.groupTitle, "", row.groupOrder || 90);
    }

    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('earn_screen_v2', '1')").run();
  })();
  console.log("[db] Екран «Отримання» перенесено в базу");
}

function seedSettingsIfNeeded() {
  const insert = db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)");
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) insert.run(key, value);
}

// Старі бази могли бути створені до появи порядку розділів.
function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
ensureColumn("earn_rules", "groupOrder", "INTEGER NOT NULL DEFAULT 0");
ensureColumn("earn_rules", "valueText", "TEXT NOT NULL DEFAULT ''");
// Обов'язкова реєстрація (нік + ID у клубі) та журнал адмінів з'явилися пізніше,
// тому старі бази доганяємо ALTER'ами — дані гравців при цьому не втрачаються.
ensureColumn("users", "nickname", "TEXT");
ensureColumn("users", "lastName", "TEXT");
ensureColumn("users", "registeredAt", "TEXT");
ensureColumn("transactions", "adminId", "TEXT");
ensureColumn("coin_requests", "cardAdminId", "TEXT");
ensureColumn("coin_requests", "cardText", "TEXT");

seedShopIfNeeded();
seedEarnRulesIfNeeded();
seedSettingsIfNeeded();
migrateEarnScreenOnce();

/* ------------------------------------------------------------------ */
/* Налаштування                                                        */
/* ------------------------------------------------------------------ */
function getSettings() {
  const rows = db.prepare("SELECT key, value FROM settings").all();
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

function setSetting(key, value) {
  db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
    String(key),
    String(value)
  );
  return getSettings();
}

/* ------------------------------------------------------------------ */
/* Користувачі                                                         */
/* ------------------------------------------------------------------ */
function getUser(telegramId) {
  const id = String(telegramId);
  let row = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  if (!row) {
    db.prepare("INSERT INTO users (id, createdAt) VALUES (?, ?)").run(id, now());
    row = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  }
  return row;
}

function touchUser(telegramId, { username, firstName, lastName } = {}) {
  const user = getUser(telegramId);
  db.prepare("UPDATE users SET username = ?, firstName = ?, lastName = ? WHERE id = ?").run(
    username ?? user.username,
    firstName ?? user.firstName,
    lastName ?? user.lastName,
    user.id
  );
  return getUser(telegramId);
}

function setPlayerId(telegramId, playerId) {
  getUser(telegramId);
  db.prepare("UPDATE users SET playerId = ? WHERE id = ?").run(playerId || null, String(telegramId));
  return getUser(telegramId);
}

// Реєстрація обов'язкова: без ніка і ClubID адмін не зможе зіставити заявку
// в застосунку з реальним гравцем за столом, тому доступ до магазину закритий,
// доки обидва поля не заповнені.
function isRegistered(user) {
  return !!(user && user.nickname && user.playerId && user.registeredAt);
}

// ClubID — це ключ до гравця в покерній кімнаті, тому один ID не може
// належати двом Telegram-акаунтам: інакше нарахування підуть не тому.
function playerIdTakenBy(playerId, exceptTelegramId) {
  const row = db
    .prepare("SELECT id FROM users WHERE playerId = ? COLLATE NOCASE AND id <> ?")
    .get(String(playerId), String(exceptTelegramId));
  return row ? row.id : null;
}

function registerUser(telegramId, { nickname, playerId }) {
  const nick = String(nickname || "").trim().slice(0, 32);
  const club = String(playerId || "").trim().slice(0, 40);
  if (nick.length < 2) return { ok: false, error: "bad_nickname" };
  if (club.length < 2) return { ok: false, error: "bad_player_id" };

  const taken = playerIdTakenBy(club, telegramId);
  if (taken) return { ok: false, error: "player_id_taken" };

  const user = getUser(telegramId);
  db.prepare("UPDATE users SET nickname = ?, playerId = ?, registeredAt = COALESCE(registeredAt, ?) WHERE id = ?").run(
    nick,
    club,
    now(),
    user.id
  );
  return { ok: true, user: getUser(telegramId) };
}

// Єдина точка зміни балансу: будь-який рух Prime Coin записується в
// історію операцій, тому «Історія» і профіль завжди збігаються з балансом.
const applyBalance = db.transaction((telegramId, amount, reason, ref = {}) => {
  const user = getUser(telegramId);
  const delta = Math.round(Number(amount));
  if (!delta) return { ok: false, error: "zero_amount", user };
  if (delta < 0 && user.balance + delta < 0) return { ok: false, error: "insufficient_funds", user };

  // Повернення за скасоване замовлення — це не заробіток, а відкат витрати:
  // інакше «всього зароблено» у профілі роздувалося б на кожному скасуванні.
  const isRefund = ref.counter === "refund";
  const earned = delta > 0 && !isRefund ? user.totalEarned + delta : user.totalEarned;
  const spent = isRefund ? Math.max(0, user.totalSpent - Math.abs(delta)) : delta < 0 ? user.totalSpent - delta : user.totalSpent;

  db.prepare("UPDATE users SET balance = ?, totalEarned = ?, totalSpent = ? WHERE id = ?").run(
    user.balance + delta,
    earned,
    spent,
    user.id
  );
  db.prepare(
    "INSERT INTO transactions (userId, amount, reason, refType, refId, adminId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).run(
    user.id,
    delta,
    reason,
    ref.type || null,
    ref.id != null ? String(ref.id) : null,
    ref.adminId != null ? String(ref.adminId) : null,
    now()
  );

  return { ok: true, user: getUser(telegramId) };
});

// «Встановити точний баланс» — окремий сценарій від «нарахувати/списати»:
// адміну зручніше вписати підсумкове число, а в історію все одно лягає різниця,
// щоб баланс і сума операцій ніколи не розходилися.
function setBalanceTo(telegramId, target, reason, ref = {}) {
  const user = getUser(telegramId);
  const value = Math.max(0, Math.round(Number(target) || 0));
  const delta = value - user.balance;
  if (!delta) return { ok: true, user, delta: 0 };
  return { ...applyBalance(user.id, delta, reason || `Баланс встановлено: ${value} PC`, ref), delta };
}

function getHistory(telegramId, limit = 100) {
  return db
    .prepare(
      `SELECT t.id, t.amount, t.reason, t.refType, t.refId, t.adminId, t.createdAt,
              a.nickname AS adminNickname, a.firstName AS adminFirstName, a.username AS adminUsername
         FROM transactions t
         LEFT JOIN users a ON a.id = t.adminId
        WHERE t.userId = ? ORDER BY t.id DESC LIMIT ?`
    )
    .all(String(telegramId), limit);
}

function getProfile(telegramId) {
  const user = getUser(telegramId);
  const orders = db.prepare("SELECT COUNT(*) c FROM orders WHERE userId = ? AND status = 'done'").get(user.id).c;
  const achievements = db
    .prepare("SELECT COUNT(*) c FROM achievements WHERE userId = ? AND status = 'approved'")
    .get(user.id).c;
  return {
    id: user.id,
    username: user.username,
    firstName: user.firstName,
    lastName: user.lastName,
    nickname: user.nickname,
    playerId: user.playerId,
    registered: isRegistered(user),
    registeredAt: user.registeredAt,
    balance: user.balance,
    totalEarned: user.totalEarned,
    totalSpent: user.totalSpent,
    ordersDone: orders,
    achievementsApproved: achievements,
    createdAt: user.createdAt,
  };
}

/* ------------------------------------------------------------------ */
/* Магазин: акції + розрахунок актуальної ціни                         */
/* ------------------------------------------------------------------ */
// Акція активна, лише якщо задано ціну і поточний момент потрапляє у вікно дат.
// Порожня дата = «без обмеження» з цього боку. Нічого чистити за розкладом
// не треба: щойно вікно закрилося, ціна сама повертається до звичайної.
function saleActive(row, at = new Date()) {
  if (row.salePrice == null) return false;
  if (row.saleStart && at < new Date(row.saleStart)) return false;
  if (row.saleEnd && at > new Date(row.saleEnd)) return false;
  return true;
}

function rowToItem(row) {
  const onSale = saleActive(row);
  let meta = {};
  try {
    meta = JSON.parse(row.meta || "{}");
  } catch (e) {
    meta = {};
  }
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle,
    description: row.description,
    kind: row.kind,
    price: onSale ? row.salePrice : row.price,
    basePrice: row.price,
    salePrice: row.salePrice,
    saleStart: row.saleStart,
    saleEnd: row.saleEnd,
    onSale,
    image: row.image,
    meta,
    active: !!row.active,
    sortOrder: row.sortOrder,
  };
}

function getShopItems({ onlyActive = true } = {}) {
  const sql = onlyActive
    ? "SELECT * FROM shop_items WHERE active = 1 ORDER BY sortOrder ASC, rowid ASC"
    : "SELECT * FROM shop_items ORDER BY sortOrder ASC, rowid ASC";
  return db.prepare(sql).all().map(rowToItem);
}

function getShopItem(id) {
  const row = db.prepare("SELECT * FROM shop_items WHERE id = ?").get(String(id));
  return row ? rowToItem(row) : null;
}

function slugify(title) {
  const base = String(title)
    .toLowerCase()
    .replace(/[^a-z0-9а-яіїєґ'ё]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || `item-${Date.now()}`;
}

function createShopItem(data) {
  let id = data.id ? String(data.id) : slugify(data.title);
  while (db.prepare("SELECT 1 FROM shop_items WHERE id = ?").get(id)) id = `${id}-${Math.floor(Math.random() * 1000)}`;

  const maxOrder = db.prepare("SELECT COALESCE(MAX(sortOrder), 0) m FROM shop_items").get().m;
  db.prepare(`
    INSERT INTO shop_items (id, title, subtitle, description, kind, price, salePrice, saleStart, saleEnd, image, meta, active, sortOrder, createdAt)
    VALUES (@id, @title, @subtitle, @description, @kind, @price, @salePrice, @saleStart, @saleEnd, @image, @meta, @active, @sortOrder, @createdAt)
  `).run({
    id,
    title: String(data.title),
    subtitle: data.subtitle || null,
    description: data.description || null,
    kind: data.kind || "simple",
    price: Number(data.price) || 0,
    salePrice: data.salePrice == null || data.salePrice === "" ? null : Number(data.salePrice),
    saleStart: data.saleStart || null,
    saleEnd: data.saleEnd || null,
    image: data.image || null,
    meta: JSON.stringify(data.meta || {}),
    active: data.active === false ? 0 : 1,
    sortOrder: data.sortOrder != null ? Number(data.sortOrder) : maxOrder + 1,
    createdAt: now(),
  });
  return getShopItem(id);
}

const ITEM_FIELDS = ["title", "subtitle", "description", "kind", "price", "salePrice", "saleStart", "saleEnd", "image", "active", "sortOrder"];

function updateShopItem(id, data) {
  const existing = db.prepare("SELECT * FROM shop_items WHERE id = ?").get(String(id));
  if (!existing) return null;

  const next = { ...existing };
  for (const field of ITEM_FIELDS) {
    if (data[field] === undefined) continue;
    if (field === "active") next.active = data.active ? 1 : 0;
    else if (field === "price" || field === "sortOrder") next[field] = Number(data[field]) || 0;
    else if (field === "salePrice") next.salePrice = data.salePrice == null || data.salePrice === "" ? null : Number(data.salePrice);
    else if (field === "saleStart" || field === "saleEnd") next[field] = data[field] || null;
    else next[field] = data[field] === null ? null : String(data[field]);
  }
  if (data.meta !== undefined) next.meta = JSON.stringify(data.meta || {});

  db.prepare(`
    UPDATE shop_items SET title=@title, subtitle=@subtitle, description=@description, kind=@kind,
      price=@price, salePrice=@salePrice, saleStart=@saleStart, saleEnd=@saleEnd,
      image=@image, meta=@meta, active=@active, sortOrder=@sortOrder
    WHERE id=@id
  `).run(next);
  return getShopItem(id);
}

function deleteShopItem(id) {
  return db.prepare("DELETE FROM shop_items WHERE id = ?").run(String(id)).changes > 0;
}

/* ------------------------------------------------------------------ */
/* Купівля товару                                                      */
/* ------------------------------------------------------------------ */
const purchase = db.transaction((telegramId, itemId, options = {}) => {
  const item = getShopItem(itemId);
  if (!item || !item.active) return { ok: false, error: "unknown_item" };

  let price = item.price;
  let quantity = 1;
  let variantLabel = null;

  if (item.kind === "variant") {
    const variants = item.meta.variants || [];
    const variant = variants.find((v) => v.label === options.variantLabel) || variants[0];
    if (!variant) return { ok: false, error: "unknown_variant" };
    // Знижка застосовується пропорційно: акція на товар працює і для номіналів.
    const discount = item.onSale && item.basePrice > 0 ? item.price / item.basePrice : 1;
    price = Math.round(Number(variant.price) * discount);
    variantLabel = variant.label;
  } else if (item.kind === "amount") {
    quantity = Math.max(1, Math.round(Number(options.quantity) || 0));
    const min = Number(item.meta.minAmount) || 1;
    if (quantity < min) return { ok: false, error: "amount_too_small", min };
    price = item.price * quantity;
  }

  const user = getUser(telegramId);
  if (user.balance < price) return { ok: false, error: "insufficient_funds", balance: user.balance, price };

  const label = variantLabel
    ? `${item.title} · ${variantLabel}`
    : item.kind === "amount"
    ? `${item.title} · ${quantity} ${item.meta.unit || "шт"}`
    : item.title;

  const info = db.prepare(`
    INSERT INTO orders (userId, itemId, itemTitle, variantLabel, quantity, price, status, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(user.id, item.id, label, variantLabel, quantity, price, now(), now());

  applyBalance(user.id, -price, `Купівля: ${label}`, { type: "order", id: info.lastInsertRowid });

  return {
    ok: true,
    order: db.prepare("SELECT * FROM orders WHERE id = ?").get(info.lastInsertRowid),
    item,
    user: getUser(telegramId),
  };
});

function getUserOrders(telegramId, limit = 50) {
  return db.prepare("SELECT * FROM orders WHERE userId = ? ORDER BY id DESC LIMIT ?").all(String(telegramId), limit);
}

function listOrders({ status } = {}) {
  const sql = status
    ? "SELECT o.*, u.username, u.firstName, u.lastName, u.nickname, u.playerId FROM orders o LEFT JOIN users u ON u.id = o.userId WHERE o.status = ? ORDER BY o.id DESC LIMIT 300"
    : "SELECT o.*, u.username, u.firstName, u.lastName, u.nickname, u.playerId FROM orders o LEFT JOIN users u ON u.id = o.userId ORDER BY o.id DESC LIMIT 300";
  return status ? db.prepare(sql).all(status) : db.prepare(sql).all();
}

// Скасування замовлення повертає Prime Coin назад — окремим рядком в історії,
// щоб гравець бачив і списання, і повернення.
const setOrderStatus = db.transaction((orderId, status, adminId = null) => {
  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(Number(orderId));
  if (!order) return { ok: false, error: "unknown_order" };
  if (order.status === status) return { ok: true, order };
  if (!["pending", "done", "canceled"].includes(status)) return { ok: false, error: "bad_status" };

  if (status === "canceled" && order.status !== "canceled") {
    applyBalance(order.userId, order.price, `Повернення: ${order.itemTitle}`, {
      type: "order-refund",
      id: order.id,
      counter: "refund",
      adminId,
    });
  }
  if (order.status === "canceled" && status !== "canceled") {
    const user = getUser(order.userId);
    if (user.balance < order.price) return { ok: false, error: "insufficient_funds" };
    applyBalance(order.userId, -order.price, `Повторне списання: ${order.itemTitle}`, { type: "order", id: order.id, adminId });
  }

  db.prepare("UPDATE orders SET status = ?, updatedAt = ? WHERE id = ?").run(status, now(), order.id);
  return { ok: true, order: db.prepare("SELECT * FROM orders WHERE id = ?").get(order.id) };
});

/* ------------------------------------------------------------------ */
/* Заявки на купівлю Prime Coin                                        */
/* ------------------------------------------------------------------ */
function createCoinRequest(telegramId, amount) {
  const user = getUser(telegramId);
  const coins = Math.max(1, Math.round(Number(amount) || 0));
  const rate = Number(getSettings().coin_rate) || 1;
  const info = db.prepare(`
    INSERT INTO coin_requests (userId, amount, payAmount, status, createdAt, updatedAt)
    VALUES (?, ?, ?, 'pending', ?, ?)
  `).run(user.id, coins, Math.round(coins * rate), now(), now());
  return db.prepare("SELECT * FROM coin_requests WHERE id = ?").get(info.lastInsertRowid);
}

function listCoinRequests({ status } = {}) {
  const sql = status
    ? "SELECT c.*, u.username, u.firstName, u.lastName, u.nickname, u.playerId FROM coin_requests c LEFT JOIN users u ON u.id = c.userId WHERE c.status = ? ORDER BY c.id DESC LIMIT 300"
    : "SELECT c.*, u.username, u.firstName, u.lastName, u.nickname, u.playerId FROM coin_requests c LEFT JOIN users u ON u.id = c.userId ORDER BY c.id DESC LIMIT 300";
  return status ? db.prepare(sql).all(status) : db.prepare(sql).all();
}

const resolveCoinRequest = db.transaction((requestId, status, adminId = null) => {
  const req = db.prepare("SELECT * FROM coin_requests WHERE id = ?").get(Number(requestId));
  if (!req) return { ok: false, error: "unknown_request" };
  if (req.status !== "pending") return { ok: false, error: "already_resolved" };

  db.prepare("UPDATE coin_requests SET status = ?, updatedAt = ? WHERE id = ?").run(status, now(), req.id);
  if (status === "approved") {
    applyBalance(req.userId, req.amount, "Купівля Prime Coin", { type: "coin-request", id: req.id, adminId });
  }
  return { ok: true, request: db.prepare("SELECT * FROM coin_requests WHERE id = ?").get(req.id) };
});

function getUserCoinRequests(telegramId, limit = 20) {
  return db.prepare("SELECT * FROM coin_requests WHERE userId = ? ORDER BY id DESC LIMIT ?").all(String(telegramId), limit);
}

// Реквізити прикріплюються до конкретної заявки: гравець бачить саме ту картку,
// яку йому надіслав адмін, а не «якусь картку клубу».
function attachCardToRequest(requestId, adminId, cardText) {
  db.prepare("UPDATE coin_requests SET cardAdminId = ?, cardText = ?, updatedAt = ? WHERE id = ?").run(
    String(adminId),
    String(cardText),
    now(),
    Number(requestId)
  );
  return db.prepare("SELECT * FROM coin_requests WHERE id = ?").get(Number(requestId));
}

function getCoinRequest(id) {
  return db.prepare("SELECT * FROM coin_requests WHERE id = ?").get(Number(id));
}

/* ------------------------------------------------------------------ */
/* Достижения                                                          */
/* ------------------------------------------------------------------ */
function createAchievement(telegramId, { category, comment, photo }) {
  const user = getUser(telegramId);
  const info = db.prepare(`
    INSERT INTO achievements (userId, category, comment, photo, status, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, 'pending', ?, ?)
  `).run(user.id, String(category), comment || null, photo || null, now(), now());
  return db.prepare("SELECT id, userId, category, comment, status, awarded, createdAt FROM achievements WHERE id = ?").get(
    info.lastInsertRowid
  );
}

function getUserAchievements(telegramId, limit = 50) {
  return db
    .prepare("SELECT id, category, comment, status, awarded, createdAt FROM achievements WHERE userId = ? ORDER BY id DESC LIMIT ?")
    .all(String(telegramId), limit);
}

function listAchievements({ status } = {}) {
  const sql = status
    ? "SELECT a.*, u.username, u.firstName, u.lastName, u.nickname, u.playerId FROM achievements a LEFT JOIN users u ON u.id = a.userId WHERE a.status = ? ORDER BY a.id DESC LIMIT 200"
    : "SELECT a.*, u.username, u.firstName, u.lastName, u.nickname, u.playerId FROM achievements a LEFT JOIN users u ON u.id = a.userId ORDER BY a.id DESC LIMIT 200";
  return status ? db.prepare(sql).all(status) : db.prepare(sql).all();
}

const resolveAchievement = db.transaction((id, { status, amount, title, adminId = null }) => {
  const row = db.prepare("SELECT * FROM achievements WHERE id = ?").get(Number(id));
  if (!row) return { ok: false, error: "unknown_achievement" };
  if (row.status !== "pending") return { ok: false, error: "already_resolved" };

  const awarded = status === "approved" ? Math.max(0, Math.round(Number(amount) || 0)) : 0;
  db.prepare("UPDATE achievements SET status = ?, awarded = ?, updatedAt = ? WHERE id = ?").run(status, awarded, now(), row.id);
  if (awarded > 0) {
    applyBalance(row.userId, awarded, title || "Досягнення підтверджено", { type: "achievement", id: row.id, adminId });
  }
  return { ok: true, achievement: db.prepare("SELECT * FROM achievements WHERE id = ?").get(row.id), awarded };
});

/* ------------------------------------------------------------------ */
/* Правила нарахування (довідник «Отримати»)                           */
/* ------------------------------------------------------------------ */
function getEarnRules({ onlyActive = true } = {}) {
  const sql = onlyActive
    ? "SELECT * FROM earn_rules WHERE active = 1 ORDER BY groupOrder ASC, sortOrder ASC"
    : "SELECT * FROM earn_rules ORDER BY groupOrder ASC, sortOrder ASC";
  return db.prepare(sql).all().map((r) => ({ ...r, active: !!r.active }));
}

function getEarnGroupRows({ onlyActive = true } = {}) {
  const sql = onlyActive
    ? "SELECT * FROM earn_groups WHERE active = 1 ORDER BY sortOrder ASC, id ASC"
    : "SELECT * FROM earn_groups ORDER BY sortOrder ASC, id ASC";
  return db.prepare(sql).all().map((g) => ({ ...g, active: !!g.active }));
}

// Те, що бачить гравець: розділ + його рядки, у заданому адміном порядку.
// Розділ без рядків теж показуємо — у нього може бути лише текст.
function getEarnGroups({ onlyActive = true } = {}) {
  const rules = getEarnRules({ onlyActive });
  return getEarnGroupRows({ onlyActive }).map((g) => ({
    id: g.id,
    groupId: g.groupId,
    title: g.title,
    note: g.note || "",
    active: g.active,
    sortOrder: g.sortOrder,
    items: rules
      .filter((r) => r.groupId === g.groupId)
      .map((r) => ({
        id: r.id,
        code: r.code,
        title: r.title,
        amount: r.amount,
        valueText: r.valueText || "",
        active: r.active,
        sortOrder: r.sortOrder,
      })),
  }));
}

function createEarnGroup(data) {
  const groupId =
    String(data.groupId || data.title || "group")
      .toLowerCase()
      .replace(/[^a-zа-яїієґ0-9]+/gi, "-")
      .replace(/^-|-$/g, "") + "-" + Date.now().toString(36).slice(-4);
  const info = db.prepare(
    "INSERT INTO earn_groups (groupId, title, note, active, sortOrder) VALUES (?, ?, ?, ?, ?)"
  ).run(groupId, String(data.title || "Новий розділ"), String(data.note || ""), data.active === false ? 0 : 1, Number(data.sortOrder) || 0);
  return db.prepare("SELECT * FROM earn_groups WHERE id = ?").get(info.lastInsertRowid);
}

function updateEarnGroup(id, data) {
  const row = db.prepare("SELECT * FROM earn_groups WHERE id = ?").get(Number(id));
  if (!row) return null;
  const title = data.title !== undefined ? String(data.title) : row.title;
  db.prepare("UPDATE earn_groups SET title = ?, note = ?, active = ?, sortOrder = ? WHERE id = ?").run(
    title,
    data.note !== undefined ? String(data.note) : row.note,
    data.active !== undefined ? (data.active ? 1 : 0) : row.active,
    data.sortOrder !== undefined ? Number(data.sortOrder) : row.sortOrder,
    row.id
  );
  // Тримаємо назву розділу в рядках синхронною — вона показується в списку правил.
  db.prepare("UPDATE earn_rules SET groupTitle = ?, groupOrder = ? WHERE groupId = ?").run(
    title,
    data.sortOrder !== undefined ? Number(data.sortOrder) : row.sortOrder,
    row.groupId
  );
  return db.prepare("SELECT * FROM earn_groups WHERE id = ?").get(row.id);
}

// Розділ видаляємо разом із його рядками — інакше вони зависають без екрана.
function deleteEarnGroup(id) {
  const row = db.prepare("SELECT * FROM earn_groups WHERE id = ?").get(Number(id));
  if (!row) return false;
  db.transaction(() => {
    db.prepare("DELETE FROM earn_rules WHERE groupId = ?").run(row.groupId);
    db.prepare("DELETE FROM earn_groups WHERE id = ?").run(row.id);
  })();
  return true;
}

function createEarnRule(data) {
  // Рядок завжди належить існуючому розділу — звідти беремо назву й порядок.
  const group = db.prepare("SELECT * FROM earn_groups WHERE groupId = ?").get(String(data.groupId || ""));
  const info = db.prepare(`
    INSERT INTO earn_rules (code, groupId, groupTitle, groupOrder, title, amount, valueText, active, sortOrder)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.code || null,
    group ? group.groupId : String(data.groupId || "custom"),
    group ? group.title : String(data.groupTitle || "Інше"),
    group ? group.sortOrder : Number(data.groupOrder) || 99,
    String(data.title),
    Number(data.amount) || 0,
    String(data.valueText || ""),
    data.active === false ? 0 : 1,
    Number(data.sortOrder) || 0
  );
  return db.prepare("SELECT * FROM earn_rules WHERE id = ?").get(info.lastInsertRowid);
}

function updateEarnRule(id, data) {
  const row = db.prepare("SELECT * FROM earn_rules WHERE id = ?").get(Number(id));
  if (!row) return null;
  // Рядок можна перенести в інший розділ — тоді підтягуємо його назву й порядок.
  const group =
    data.groupId !== undefined
      ? db.prepare("SELECT * FROM earn_groups WHERE groupId = ?").get(String(data.groupId))
      : null;

  db.prepare(
    "UPDATE earn_rules SET groupId = ?, groupTitle = ?, groupOrder = ?, title = ?, amount = ?, valueText = ?, active = ?, sortOrder = ? WHERE id = ?"
  ).run(
    group ? group.groupId : row.groupId,
    group ? group.title : data.groupTitle !== undefined ? String(data.groupTitle) : row.groupTitle,
    group ? group.sortOrder : row.groupOrder,
    data.title !== undefined ? String(data.title) : row.title,
    data.amount !== undefined ? Number(data.amount) : row.amount,
    data.valueText !== undefined ? String(data.valueText) : row.valueText || "",
    data.active !== undefined ? (data.active ? 1 : 0) : row.active,
    data.sortOrder !== undefined ? Number(data.sortOrder) : row.sortOrder,
    row.id
  );
  return db.prepare("SELECT * FROM earn_rules WHERE id = ?").get(row.id);
}

function deleteEarnRule(id) {
  return db.prepare("DELETE FROM earn_rules WHERE id = ?").run(Number(id)).changes > 0;
}

/* ------------------------------------------------------------------ */
/* Автонарахування за рейк і депозит                                   */
/* ------------------------------------------------------------------ */
function accrue(telegramId, type, baseAmount, adminId = null) {
  const settings = getSettings();
  const percent = Number(type === "rake" ? settings.rake_percent : settings.deposit_percent) || 0;
  const base = Math.max(0, Number(baseAmount) || 0);
  const coins = Math.floor((base * percent) / 100);
  if (coins <= 0) return { ok: false, error: "zero_amount" };

  const label = type === "rake" ? `За рейк (${percent}% від ${base} грн)` : `За депозит (${percent}% від ${base} грн)`;
  const result = applyBalance(telegramId, coins, label, { type: `accrual-${type}`, adminId });
  return { ok: result.ok, coins, percent, base, user: result.user };
}

/* ------------------------------------------------------------------ */
/* Зведення для адмінки                                                */
/* ------------------------------------------------------------------ */
function getStats() {
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  return {
    users: one("SELECT COUNT(*) c FROM users").c,
    coinsInCirculation: one("SELECT COALESCE(SUM(balance), 0) c FROM users").c,
    pendingOrders: one("SELECT COUNT(*) c FROM orders WHERE status = 'pending'").c,
    pendingAchievements: one("SELECT COUNT(*) c FROM achievements WHERE status = 'pending'").c,
    pendingCoinRequests: one("SELECT COUNT(*) c FROM coin_requests WHERE status = 'pending'").c,
    activeItems: one("SELECT COUNT(*) c FROM shop_items WHERE active = 1").c,
  };
}

function findUsers(query, limit = 30) {
  const q = `%${String(query || "").trim()}%`;
  return db
    .prepare(
      `SELECT id, username, firstName, lastName, nickname, playerId, registeredAt, balance, totalEarned, totalSpent, createdAt
         FROM users
        WHERE id LIKE ? OR username LIKE ? OR firstName LIKE ? OR nickname LIKE ? OR playerId LIKE ?
        ORDER BY balance DESC LIMIT ?`
    )
    .all(q, q, q, q, q, limit);
}

/* ------------------------------------------------------------------ */
/* Журнал дій адміністраторів                                          */
/* ------------------------------------------------------------------ */
// Один запис = одна дія адміна. Пишемо і суму, і текстовий опис: суму зручно
// підсумовувати, опис — читати, не звіряючись із кодом дії.
function logAdmin({ adminId, adminName, action, targetUserId, amount, details }) {
  if (!adminId) return null;
  const info = db.prepare(`
    INSERT INTO admin_log (adminId, adminName, action, targetUserId, amount, details, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    String(adminId),
    adminName || null,
    String(action),
    targetUserId != null ? String(targetUserId) : null,
    amount != null ? Math.round(Number(amount)) : null,
    details || null,
    now()
  );
  return info.lastInsertRowid;
}

function listAdminLog({ adminId, targetUserId, action, q, limit = 200 } = {}) {
  const where = [];
  const args = [];
  if (adminId) {
    where.push("l.adminId = ?");
    args.push(String(adminId));
  }
  if (targetUserId) {
    where.push("l.targetUserId = ?");
    args.push(String(targetUserId));
  }
  if (action) {
    where.push("l.action = ?");
    args.push(String(action));
  }
  if (q && String(q).trim()) {
    const like = `%${String(q).trim()}%`;
    where.push("(l.adminName LIKE ? OR l.details LIKE ? OR u.nickname LIKE ? OR u.username LIKE ? OR u.playerId LIKE ? OR l.targetUserId LIKE ?)");
    args.push(like, like, like, like, like, like);
  }

  const sql = `
    SELECT l.*, u.username, u.firstName, u.lastName, u.nickname, u.playerId
      FROM admin_log l
      LEFT JOIN users u ON u.id = l.targetUserId
      ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY l.id DESC LIMIT ?`;
  return db.prepare(sql).all(...args, Math.min(500, Number(limit) || 200));
}

// Зведення «хто скільки видав» — для власника клубу це головна цифра журналу.
function getAdminTotals() {
  return db
    .prepare(
      `SELECT adminId, MAX(adminName) adminName, COUNT(*) actions,
              COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) granted,
              COALESCE(SUM(CASE WHEN amount < 0 THEN -amount ELSE 0 END), 0) taken
         FROM admin_log GROUP BY adminId ORDER BY actions DESC`
    )
    .all();
}

/* ------------------------------------------------------------------ */
/* Реквізити адміністраторів                                           */
/* ------------------------------------------------------------------ */
function getAdminCard(adminId) {
  return db.prepare("SELECT * FROM admin_cards WHERE adminId = ?").get(String(adminId)) || null;
}

function saveAdminCard(adminId, data) {
  const existing = getAdminCard(adminId);
  const next = {
    adminId: String(adminId),
    adminName: data.adminName ?? existing?.adminName ?? null,
    cardNumber: data.cardNumber !== undefined ? String(data.cardNumber || "").trim().slice(0, 40) : existing?.cardNumber || null,
    cardHolder: data.cardHolder !== undefined ? String(data.cardHolder || "").trim().slice(0, 80) : existing?.cardHolder || null,
    bank: data.bank !== undefined ? String(data.bank || "").trim().slice(0, 60) : existing?.bank || null,
    note: data.note !== undefined ? String(data.note || "").trim().slice(0, 300) : existing?.note || null,
    active: data.active !== undefined ? (data.active ? 1 : 0) : existing?.active ?? 1,
    updatedAt: now(),
  };
  db.prepare(`
    INSERT INTO admin_cards (adminId, adminName, cardNumber, cardHolder, bank, note, active, updatedAt)
    VALUES (@adminId, @adminName, @cardNumber, @cardHolder, @bank, @note, @active, @updatedAt)
    ON CONFLICT(adminId) DO UPDATE SET adminName=excluded.adminName, cardNumber=excluded.cardNumber,
      cardHolder=excluded.cardHolder, bank=excluded.bank, note=excluded.note,
      active=excluded.active, updatedAt=excluded.updatedAt
  `).run(next);
  return getAdminCard(adminId);
}

function listAdminCards({ onlyActive = false } = {}) {
  const sql = onlyActive
    ? "SELECT * FROM admin_cards WHERE active = 1 AND cardNumber IS NOT NULL AND cardNumber <> '' ORDER BY adminName"
    : "SELECT * FROM admin_cards ORDER BY adminName";
  return db.prepare(sql).all();
}

function deleteAdminCard(adminId) {
  return db.prepare("DELETE FROM admin_cards WHERE adminId = ?").run(String(adminId)).changes > 0;
}

module.exports = {
  getSettings,
  setSetting,
  getUser,
  touchUser,
  setPlayerId,
  isRegistered,
  registerUser,
  playerIdTakenBy,
  applyBalance,
  setBalanceTo,
  getHistory,
  getProfile,
  getShopItems,
  getShopItem,
  createShopItem,
  updateShopItem,
  deleteShopItem,
  purchase,
  getUserOrders,
  listOrders,
  setOrderStatus,
  createCoinRequest,
  listCoinRequests,
  getUserCoinRequests,
  getCoinRequest,
  attachCardToRequest,
  resolveCoinRequest,
  createAchievement,
  getUserAchievements,
  listAchievements,
  resolveAchievement,
  getEarnRules,
  getEarnGroups,
  createEarnGroup,
  updateEarnGroup,
  deleteEarnGroup,
  createEarnRule,
  updateEarnRule,
  deleteEarnRule,
  accrue,
  getStats,
  findUsers,
  logAdmin,
  listAdminLog,
  getAdminTotals,
  getAdminCard,
  saveAdminCard,
  listAdminCards,
  deleteAdminCard,
};
