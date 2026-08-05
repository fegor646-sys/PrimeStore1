require("dotenv").config();

const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");

const db = require("./db");
const { ACHIEVEMENT_CATEGORIES } = require("./rewards");
const tg = require("./telegram");

const app = express();
app.use(cors());
// Скриншоти досягнень приходять як base64 усередині JSON, тому ліміт вищий за типовий.
app.use(express.json({ limit: "8mb" }));

/* ------------------------------------------------------------------ */
/* Автентифікація                                                      */
/* ------------------------------------------------------------------ */
function auth(req, res, next) {
  const initData = (req.body && req.body.initData) || req.query.initData;
  const tgUser = tg.verifyInitData(initData);
  if (!tgUser) return res.status(401).json({ success: false, error: "invalid_init_data" });
  req.tgUser = tgUser;
  next();
}

function requireAdmin(req, res, next) {
  auth(req, res, () => {
    if (!tg.isAdmin(req.tgUser.id)) return res.status(403).json({ success: false, error: "not_admin" });
    next();
  });
}

// Реєстрація обов'язкова для будь-якої дії, що доходить до адміна: покупка,
// заявка на PC, досягнення. Інакше в панелі з'являлися б заявки від «Гравця»
// без ніка і ClubID, і зіставити їх з людиною за столом було б неможливо.
function requireRegistered(req, res, next) {
  auth(req, res, () => {
    if (!db.isRegistered(db.getUser(req.tgUser.id))) {
      return res.status(403).json({ success: false, error: "not_registered" });
    }
    next();
  });
}

// Підпис адміна для журналу: показуємо так, як його впізнає власник клубу.
function adminName(tgUser) {
  const name = [tgUser?.first_name, tgUser?.last_name].filter(Boolean).join(" ");
  return tgUser?.username ? `${name || "Адмін"} (@${tgUser.username})` : name || `ID ${tgUser?.id}`;
}

/* ------------------------------------------------------------------ */
/* API гравця                                                          */
/* ------------------------------------------------------------------ */
app.post("/api/auth", auth, (req, res) => {
  db.touchUser(req.tgUser.id, {
    username: req.tgUser.username || null,
    firstName: req.tgUser.first_name || null,
    lastName: req.tgUser.last_name || null,
  });
  res.json({
    success: true,
    profile: db.getProfile(req.tgUser.id),
    isAdmin: tg.isAdmin(req.tgUser.id),
    settings: db.getSettings(),
    categories: ACHIEVEMENT_CATEGORIES,
  });
});

// Один запит віддає все, що потрібно головному екрану — менше round-trip'ів
// на мобільному інтернеті.
app.get("/api/state", auth, (req, res) => {
  // Ім'я/юзернейм у Telegram змінюються — оновлюємо на кожному вході,
  // щоб адмін завжди бачив актуальний контакт гравця.
  db.touchUser(req.tgUser.id, {
    username: req.tgUser.username || null,
    firstName: req.tgUser.first_name || null,
    lastName: req.tgUser.last_name || null,
  });
  res.json({
    success: true,
    profile: db.getProfile(req.tgUser.id),
    coinRequests: db.getUserCoinRequests(req.tgUser.id, 10),
    items: db.getShopItems({ onlyActive: true }),
    earn: db.getEarnGroups(),
    orders: db.getUserOrders(req.tgUser.id, 30),
    achievements: db.getUserAchievements(req.tgUser.id, 30),
    history: db.getHistory(req.tgUser.id, 100),
    settings: db.getSettings(),
    categories: ACHIEVEMENT_CATEGORIES,
    isAdmin: tg.isAdmin(req.tgUser.id),
  });
});

// Обов'язкова реєстрація на вході: нік + ClubID. Той самий ендпоінт
// використовується і для подальшого редагування даних із профілю.
app.post("/api/register", auth, (req, res) => {
  const wasRegistered = db.isRegistered(db.getUser(req.tgUser.id));
  const result = db.registerUser(req.tgUser.id, {
    nickname: req.body.nickname,
    playerId: req.body.playerId,
  });
  if (!result.ok) return res.status(400).json({ success: false, ...result });

  db.touchUser(req.tgUser.id, {
    username: req.tgUser.username || null,
    firstName: req.tgUser.first_name || null,
    lastName: req.tgUser.last_name || null,
  });

  if (!wasRegistered) tg.notifyNewRegistration(req.tgUser, db.getUser(req.tgUser.id)).catch((e) => console.error(e));
  res.json({ success: true, profile: db.getProfile(req.tgUser.id) });
});

app.post("/api/shop/buy", (req, res) => {
  requireRegistered(req, res, async () => {
    const result = db.purchase(req.tgUser.id, req.body.itemId, {
      variantLabel: req.body.variantLabel,
      quantity: req.body.quantity,
    });
    if (!result.ok) return res.status(400).json({ success: false, ...result });

    tg.notifyNewOrder(req.tgUser, result.user, result.order).catch((e) => console.error(e));
    res.json({
      success: true,
      order: result.order,
      profile: db.getProfile(req.tgUser.id),
      history: db.getHistory(req.tgUser.id, 100),
      orders: db.getUserOrders(req.tgUser.id, 30),
    });
  });
});

app.post("/api/coins/request", (req, res) => {
  requireRegistered(req, res, () => {
    const amount = Math.round(Number(req.body.amount) || 0);
    if (amount <= 0) return res.status(400).json({ success: false, error: "bad_amount" });

    const request = db.createCoinRequest(req.tgUser.id, amount);
    tg.notifyNewCoinRequest(req.tgUser, db.getUser(req.tgUser.id), request).catch((e) => console.error(e));
    res.json({ success: true, request, coinRequests: db.getUserCoinRequests(req.tgUser.id, 10) });
  });
});

app.post("/api/achievements", (req, res) => {
  requireRegistered(req, res, () => {
    const category = String(req.body.category || "");
    const known = ACHIEVEMENT_CATEGORIES.find((c) => c.id === category);
    if (!known) return res.status(400).json({ success: false, error: "unknown_category" });

    const photo = typeof req.body.photo === "string" && req.body.photo.startsWith("data:image/") ? req.body.photo : null;
    const comment = String(req.body.comment || "").slice(0, 500);
    const achievement = db.createAchievement(req.tgUser.id, { category, comment, photo });

    tg.notifyNewAchievement(req.tgUser, db.getUser(req.tgUser.id), achievement, known.title).catch((e) => console.error(e));
    res.json({ success: true, achievement, achievements: db.getUserAchievements(req.tgUser.id, 30) });
  });
});

/* ------------------------------------------------------------------ */
/* API адміна                                                          */
/* ------------------------------------------------------------------ */
app.get("/api/admin/overview", requireAdmin, (req, res) => {
  res.json({
    success: true,
    stats: db.getStats(),
    orders: db.listOrders({ status: "pending" }),
    coinRequests: db.listCoinRequests({ status: "pending" }),
    achievements: db.listAchievements({ status: "pending" }),
    settings: db.getSettings(),
    myCard: db.getAdminCard(req.tgUser.id),
    adminId: String(req.tgUser.id),
  });
});

/* ------------------------------------------------------------------ */
/* Завантаження зображень товарів                                      */
/* ------------------------------------------------------------------ */
// Зображення лежать файлами в public/uploads, а в базі зберігається лише шлях.
// Так /api/state залишається легким — інакше кожне завантаження застосунку
// тягнуло б усі зображення асортименту в base64.
const UPLOAD_DIR = path.join(__dirname, "public", "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Видаляємо лише те, що лежить у нашій папці завантажень: шлях із сіду
// (assets/items/...) або зовнішнє посилання чіпати не можна.
function removeUpload(imagePath) {
  const value = String(imagePath || "");
  if (!value.startsWith("uploads/") || value.includes("..")) return;
  const file = path.join(UPLOAD_DIR, path.basename(value));
  fs.promises.unlink(file).catch(() => {});
}

app.post("/api/admin/upload", requireAdmin, (req, res) => {
  const match = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/i.exec(String(req.body.image || ""));
  if (!match) return res.status(400).json({ success: false, error: "bad_image" });

  const ext = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.length > 4 * 1024 * 1024) return res.status(400).json({ success: false, error: "too_large" });

  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  try {
    fs.writeFileSync(path.join(UPLOAD_DIR, name), buffer);
  } catch (err) {
    console.error("upload failed:", err);
    return res.status(500).json({ success: false, error: "write_failed" });
  }

  if (req.body.replace) removeUpload(req.body.replace);
  res.json({ success: true, path: `uploads/${name}` });
});

app.get("/api/admin/items", requireAdmin, (req, res) => {
  res.json({ success: true, items: db.getShopItems({ onlyActive: false }) });
});

app.post("/api/admin/items", requireAdmin, (req, res) => {
  if (!String(req.body.title || "").trim()) return res.status(400).json({ success: false, error: "bad_title" });
  res.json({ success: true, item: db.createShopItem(req.body) });
});

app.put("/api/admin/items/:id", requireAdmin, (req, res) => {
  const previous = db.getShopItem(req.params.id);
  const item = db.updateShopItem(req.params.id, req.body);
  if (!item) return res.status(404).json({ success: false, error: "unknown_item" });
  // Зображення замінили — старий файл більше нікому не потрібен.
  if (previous && previous.image && previous.image !== item.image) removeUpload(previous.image);
  res.json({ success: true, item });
});

app.delete("/api/admin/items/:id", requireAdmin, (req, res) => {
  const item = db.getShopItem(req.params.id);
  const deleted = db.deleteShopItem(req.params.id);
  if (deleted && item) removeUpload(item.image);
  res.json({ success: deleted });
});

app.get("/api/admin/orders", requireAdmin, (req, res) => {
  res.json({ success: true, orders: db.listOrders({ status: req.query.status || null }) });
});

app.post("/api/admin/orders/:id/status", requireAdmin, (req, res) => {
  const result = db.setOrderStatus(req.params.id, String(req.body.status), req.tgUser.id);
  if (!result.ok) return res.status(400).json({ success: false, ...result });

  db.logAdmin({
    adminId: req.tgUser.id,
    adminName: adminName(req.tgUser),
    action: req.body.status === "done" ? "order_done" : req.body.status === "canceled" ? "order_canceled" : "order_status",
    targetUserId: result.order.userId,
    // У підсумках журналу amount означає «скільки PC рух адміна додав або забрав».
    // Видача товару балансу не змінює (гравець списав PC ще на покупці),
    // а скасування реально повертає монети — тому плюс лише тут.
    amount: req.body.status === "canceled" ? result.order.price : 0,
    details: `${req.body.status === "done" ? "Видав" : req.body.status === "canceled" ? "Скасував" : "Змінив статус"} замовлення #${result.order.id}: ${result.order.itemTitle} (${result.order.price} PC)`,
  });

  const text =
    req.body.status === "done"
      ? `✅ Замовлення #${result.order.id} виконано: <b>${tg.escapeHtml(result.order.itemTitle)}</b>`
      : req.body.status === "canceled"
      ? `🔴 Замовлення #${result.order.id} скасовано. На баланс повернено <b>${result.order.price} PC</b>.`
      : null;
  if (text) tg.notifyUser(result.order.userId, text).catch((e) => console.error(e));

  res.json({ success: true, order: result.order });
});

app.get("/api/admin/coin-requests", requireAdmin, (req, res) => {
  res.json({ success: true, requests: db.listCoinRequests({ status: req.query.status || null }) });
});

app.post("/api/admin/coin-requests/:id/resolve", requireAdmin, (req, res) => {
  const status = req.body.status === "approved" ? "approved" : "rejected";
  const result = db.resolveCoinRequest(req.params.id, status, req.tgUser.id);
  if (!result.ok) return res.status(400).json({ success: false, ...result });

  db.logAdmin({
    adminId: req.tgUser.id,
    adminName: adminName(req.tgUser),
    action: status === "approved" ? "coin_approved" : "coin_rejected",
    targetUserId: result.request.userId,
    amount: status === "approved" ? result.request.amount : 0,
    details: `${status === "approved" ? "Продав" : "Відхилив продаж"} ${result.request.amount} PC за ${result.request.payAmount} грн (заявка #${result.request.id})`,
  });

  const text =
    status === "approved"
      ? `💰 Оплату підтверджено. Нараховано <b>${result.request.amount} Prime Coin</b>.`
      : `❌ Заявку на купівлю Prime Coin відхилено.`;
  tg.notifyUser(result.request.userId, text).catch((e) => console.error(e));

  res.json({ success: true, request: result.request });
});

app.get("/api/admin/achievements", requireAdmin, (req, res) => {
  res.json({ success: true, achievements: db.listAchievements({ status: req.query.status || null }) });
});

app.post("/api/admin/achievements/:id/resolve", requireAdmin, (req, res) => {
  const status = req.body.status === "approved" ? "approved" : "rejected";
  const result = db.resolveAchievement(req.params.id, {
    status,
    amount: req.body.amount,
    title: req.body.title || "Досягнення підтверджено",
    adminId: req.tgUser.id,
  });
  if (!result.ok) return res.status(400).json({ success: false, ...result });

  db.logAdmin({
    adminId: req.tgUser.id,
    adminName: adminName(req.tgUser),
    action: status === "approved" ? "ach_approved" : "ach_rejected",
    targetUserId: result.achievement.userId,
    amount: result.awarded || 0,
    details: `${status === "approved" ? `Підтвердив досягнення #${result.achievement.id} і нарахував ${result.awarded} PC` : `Відхилив досягнення #${result.achievement.id}`}`,
  });

  const text =
    status === "approved"
      ? `🏆 Досягнення підтверджено. Нараховано <b>${result.awarded} Prime Coin</b>.`
      : `❌ Заявку на досягнення відхилено.`;
  tg.notifyUser(result.achievement.userId, text).catch((e) => console.error(e));

  res.json({ success: true, achievement: result.achievement });
});

// Уся вкладка «Отримання» одним запитом: розділи з рядками (разом із прихованими).
app.get("/api/admin/earn", requireAdmin, (req, res) => {
  res.json({ success: true, groups: db.getEarnGroups({ onlyActive: false }), settings: db.getSettings() });
});

app.post("/api/admin/earn-groups", requireAdmin, (req, res) => {
  if (!String(req.body.title || "").trim()) return res.status(400).json({ success: false, error: "bad_title" });
  res.json({ success: true, group: db.createEarnGroup(req.body) });
});

app.put("/api/admin/earn-groups/:id", requireAdmin, (req, res) => {
  const group = db.updateEarnGroup(req.params.id, req.body);
  if (!group) return res.status(404).json({ success: false, error: "unknown_group" });
  res.json({ success: true, group });
});

app.delete("/api/admin/earn-groups/:id", requireAdmin, (req, res) => {
  res.json({ success: db.deleteEarnGroup(req.params.id) });
});

app.get("/api/admin/earn-rules", requireAdmin, (req, res) => {
  res.json({ success: true, rules: db.getEarnRules({ onlyActive: false }) });
});

app.post("/api/admin/earn-rules", requireAdmin, (req, res) => {
  if (!String(req.body.title || "").trim()) return res.status(400).json({ success: false, error: "bad_title" });
  res.json({ success: true, rule: db.createEarnRule(req.body) });
});

app.put("/api/admin/earn-rules/:id", requireAdmin, (req, res) => {
  const rule = db.updateEarnRule(req.params.id, req.body);
  if (!rule) return res.status(404).json({ success: false, error: "unknown_rule" });
  res.json({ success: true, rule });
});

app.delete("/api/admin/earn-rules/:id", requireAdmin, (req, res) => {
  res.json({ success: db.deleteEarnRule(req.params.id) });
});

app.get("/api/admin/users", requireAdmin, (req, res) => {
  res.json({ success: true, users: db.findUsers(req.query.q || "") });
});

// Керування балансом гравця. Чотири режими:
//   rake / deposit — відсоток від суми (рахує сервер);
//   add            — нарахувати рівно N PC;
//   subtract       — списати рівно N PC (забрати);
//   set            — виставити підсумковий баланс, різниця йде в історію.
// Кожна дія потрапляє і в історію гравця (з adminId), і в журнал адмінів.
app.post("/api/admin/balance", requireAdmin, (req, res) => {
  const { targetUserId, mode, value, reason } = req.body;
  if (!targetUserId) return res.status(400).json({ success: false, error: "missing_target" });

  const target = db.getUser(targetUserId);
  const label = target.nickname ? `${target.nickname} (ClubID ${target.playerId || "—"})` : `ID ${targetUserId}`;
  const log = (action, amount, details) =>
    db.logAdmin({ adminId: req.tgUser.id, adminName: adminName(req.tgUser), action, targetUserId, amount, details });

  if (mode === "rake" || mode === "deposit") {
    const result = db.accrue(targetUserId, mode, value, req.tgUser.id);
    if (!result.ok) return res.status(400).json({ success: false, ...result });
    log(
      `accrual_${mode}`,
      result.coins,
      `Нарахував ${result.coins} PC гравцю ${label} — ${mode === "rake" ? "за рейк" : "за депозит"} (${result.percent}% від ${result.base} грн)`
    );
    tg.notifyUser(
      targetUserId,
      `💎 Нараховано <b>${result.coins} Prime Coin</b> — ${mode === "rake" ? "за рейк" : "за депозит"} (${result.percent}% від ${result.base} грн).`
    ).catch((e) => console.error(e));
    return res.json({ success: true, coins: result.coins, profile: db.getProfile(targetUserId) });
  }

  if (mode === "set") {
    const result = db.setBalanceTo(targetUserId, value, reason || "Баланс скориговано адміністратором", {
      type: "admin-set",
      adminId: req.tgUser.id,
    });
    if (!result.ok) return res.status(400).json({ success: false, ...result });
    const profile = db.getProfile(targetUserId);
    log("balance_set", result.delta, `Встановив баланс гравця ${label}: ${profile.balance} PC (зміна ${result.delta > 0 ? "+" : ""}${result.delta} PC)`);
    if (result.delta) {
      tg.notifyUser(
        targetUserId,
        result.delta > 0
          ? `💎 Ваш баланс поповнено на <b>${result.delta} PC</b>. Поточний баланс: <b>${profile.balance} PC</b>.`
          : `➖ З вашого балансу списано <b>${Math.abs(result.delta)} PC</b>. Поточний баланс: <b>${profile.balance} PC</b>.`
      ).catch((e) => console.error(e));
    }
    return res.json({ success: true, profile, delta: result.delta });
  }

  // add / subtract / manual (сумісність зі старим фронтендом: там знак у самому числі)
  const raw = Math.round(Number(value) || 0);
  const amount = mode === "subtract" ? -Math.abs(raw) : mode === "add" ? Math.abs(raw) : raw;
  if (!amount) return res.status(400).json({ success: false, error: "zero_amount" });

  const fallbackReason = amount > 0 ? "Нарахування адміністратором" : "Списання адміністратором";
  const result = db.applyBalance(targetUserId, amount, reason || fallbackReason, {
    type: amount > 0 ? "admin-add" : "admin-subtract",
    adminId: req.tgUser.id,
  });
  if (!result.ok) return res.status(400).json({ success: false, ...result });

  const profile = db.getProfile(targetUserId);
  log(
    amount > 0 ? "balance_add" : "balance_subtract",
    amount,
    `${amount > 0 ? "Нарахував" : "Списав"} ${Math.abs(amount)} PC ${amount > 0 ? "гравцю" : "у гравця"} ${label}${
      reason ? ` — ${reason}` : ""
    }. Баланс після: ${profile.balance} PC`
  );

  tg.notifyUser(
    targetUserId,
    amount > 0
      ? `💎 Нараховано <b>${amount} Prime Coin</b>.${reason ? `\n${tg.escapeHtml(reason)}` : ""}\nПоточний баланс: <b>${profile.balance} PC</b>.`
      : `➖ Списано <b>${Math.abs(amount)} Prime Coin</b>.${reason ? `\n${tg.escapeHtml(reason)}` : ""}\nПоточний баланс: <b>${profile.balance} PC</b>.`
  ).catch((e) => console.error(e));

  res.json({ success: true, profile });
});

app.get("/api/admin/user/:id", requireAdmin, (req, res) => {
  res.json({
    success: true,
    profile: db.getProfile(req.params.id),
    history: db.getHistory(req.params.id, 50),
    orders: db.getUserOrders(req.params.id, 30),
    log: db.listAdminLog({ targetUserId: req.params.id, limit: 50 }),
  });
});

/* ------------------------------------------------------------------ */
/* Журнал дій адміністраторів                                          */
/* ------------------------------------------------------------------ */
app.get("/api/admin/log", requireAdmin, (req, res) => {
  res.json({
    success: true,
    log: db.listAdminLog({
      adminId: req.query.adminId || null,
      targetUserId: req.query.userId || null,
      action: req.query.action || null,
      q: req.query.q || null,
      limit: req.query.limit || 200,
    }),
    totals: db.getAdminTotals(),
  });
});

/* ------------------------------------------------------------------ */
/* Реквізити адміністраторів                                           */
/* ------------------------------------------------------------------ */
app.get("/api/admin/cards", requireAdmin, (req, res) => {
  res.json({ success: true, myCard: db.getAdminCard(req.tgUser.id), cards: db.listAdminCards() });
});

// Кожен адмін редагує ЛИШЕ свою картку — щоб ніхто випадково (чи навмисно)
// не підмінив реквізити колеги й не перенаправив оплати на себе.
app.post("/api/admin/cards", requireAdmin, (req, res) => {
  const card = db.saveAdminCard(req.tgUser.id, {
    adminName: adminName(req.tgUser),
    cardNumber: req.body.cardNumber,
    cardHolder: req.body.cardHolder,
    bank: req.body.bank,
    note: req.body.note,
    active: req.body.active !== false,
  });
  db.logAdmin({
    adminId: req.tgUser.id,
    adminName: adminName(req.tgUser),
    action: "card_updated",
    details: `Оновив власні реквізити для оплати${card.cardNumber ? ` (••••${String(card.cardNumber).replace(/\D/g, "").slice(-4)})` : ""}`,
  });
  res.json({ success: true, myCard: card, cards: db.listAdminCards() });
});

app.delete("/api/admin/cards", requireAdmin, (req, res) => {
  const deleted = db.deleteAdminCard(req.tgUser.id);
  if (deleted) {
    db.logAdmin({ adminId: req.tgUser.id, adminName: adminName(req.tgUser), action: "card_deleted", details: "Видалив власні реквізити" });
  }
  res.json({ success: deleted, cards: db.listAdminCards() });
});

// Надіслати гравцю реквізити по конкретній заявці на купівлю Prime Coin.
app.post("/api/admin/coin-requests/:id/send-card", requireAdmin, (req, res) => {
  const request = db.getCoinRequest(req.params.id);
  if (!request) return res.status(404).json({ success: false, error: "unknown_request" });

  const card = db.getAdminCard(req.tgUser.id);
  if (!card || !card.cardNumber) return res.status(400).json({ success: false, error: "no_card" });

  const cardText =
    `💳 Реквізити для оплати\n` +
    `Картка: ${card.cardNumber}\n` +
    (card.cardHolder ? `Отримувач: ${card.cardHolder}\n` : "") +
    (card.bank ? `Банк: ${card.bank}\n` : "") +
    `Сума: ${request.payAmount} грн (за ${request.amount} PC)` +
    (card.note ? `\n${card.note}` : "");

  db.attachCardToRequest(request.id, req.tgUser.id, cardText);

  tg.notifyUser(
    request.userId,
    `💳 <b>Реквізити для оплати заявки #${request.id}</b>\n\n` +
      `Картка: <code>${tg.escapeHtml(card.cardNumber)}</code>\n` +
      (card.cardHolder ? `Отримувач: <b>${tg.escapeHtml(card.cardHolder)}</b>\n` : "") +
      (card.bank ? `Банк: ${tg.escapeHtml(card.bank)}\n` : "") +
      `\n💵 До сплати: <b>${request.payAmount} грн</b> за <b>${request.amount} Prime Coin</b>\n` +
      (card.note ? `\n${tg.escapeHtml(card.note)}\n` : "") +
      `\nПісля оплати надішліть скриншот адміністратору — Prime Coin нарахуються після підтвердження.`
  ).catch((e) => console.error(e));

  db.logAdmin({
    adminId: req.tgUser.id,
    adminName: adminName(req.tgUser),
    action: "card_sent",
    targetUserId: request.userId,
    amount: 0,
    details: `Надіслав реквізити по заявці #${request.id} на ${request.amount} PC (${request.payAmount} грн)`,
  });

  res.json({ success: true, request: db.getCoinRequest(request.id) });
});

// Швидке повідомлення гравцю з адмін-панелі — «наладити комунікацію»
// без перемикання в інший чат.
app.post("/api/admin/message", requireAdmin, (req, res) => {
  const targetUserId = String(req.body.targetUserId || "");
  const text = String(req.body.text || "").trim().slice(0, 2000);
  if (!targetUserId || !text) return res.status(400).json({ success: false, error: "bad_request" });

  tg.notifyUser(targetUserId, `✉️ <b>Повідомлення від адміністрації</b>\n\n${tg.escapeHtml(text)}`).catch((e) => console.error(e));
  db.logAdmin({
    adminId: req.tgUser.id,
    adminName: adminName(req.tgUser),
    action: "message_sent",
    targetUserId,
    details: `Написав гравцю: ${text.slice(0, 120)}`,
  });
  res.json({ success: true });
});

app.get("/api/admin/settings", requireAdmin, (req, res) => {
  res.json({ success: true, settings: db.getSettings() });
});

app.post("/api/admin/settings", requireAdmin, (req, res) => {
  let settings = db.getSettings();
  for (const [key, value] of Object.entries(req.body.settings || {})) settings = db.setSetting(key, value);
  res.json({ success: true, settings });
});

/* ------------------------------------------------------------------ */
/* Статика                                                             */
/* ------------------------------------------------------------------ */
const PUBLIC_DIR = path.join(__dirname, "public");
app.use(express.static(PUBLIC_DIR));
app.get("/", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "index.html")));
app.get("/admin.html", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "admin.html")));
app.get("/health", (req, res) => res.json({ ok: true }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`PRIME STORE запущено на порту ${PORT}`));
