const crypto = require("crypto");

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_IDS = (process.env.ADMIN_IDS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

// У розробці initData з браузера немає — DEV_USER_ID дозволяє відкрити Mini App
// просто в браузері. На проді змінну не задаємо, і працює лише Telegram.
const DEV_USER_ID = process.env.DEV_USER_ID || "";

// Необов'язковий спільний чат/канал адмінів: якщо заданий, усі сповіщення
// дублюються туди — зручно, коли адмінів більше двох.
const ADMIN_CHAT_ID = (process.env.ADMIN_CHAT_ID || "").trim();

/**
 * Перевіряє initData від Telegram.WebApp. Це єдиний надійний спосіб
 * дізнатися, що запит справді від заявленого користувача — telegramId
 * з тіла запиту довіряти не можна.
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
function verifyInitData(initData) {
  if (DEV_USER_ID && (!initData || initData === "dev")) {
    return { id: DEV_USER_ID, first_name: "Dev", username: "dev" };
  }
  if (!initData || typeof initData !== "string") return null;
  if (!BOT_TOKEN) {
    console.warn("BOT_TOKEN не задано — перевірити initData неможливо");
    return null;
  }

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secretKey = crypto.createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  const computed = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  if (computed !== hash) return null;

  try {
    const user = JSON.parse(params.get("user"));
    return user && user.id ? user : null;
  } catch (e) {
    return null;
  }
}

function isAdmin(telegramId) {
  return ADMIN_IDS.includes(String(telegramId));
}

function escapeHtml(str) {
  return String(str ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function sendMessage(chatId, text, extra = {}) {
  if (!BOT_TOKEN) return;
  try {
    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        ...extra,
      }),
    });
    if (!res.ok) console.error("sendMessage failed:", res.status, await res.text());
  } catch (err) {
    console.error("sendMessage error:", err);
  }
}

// Повідомлення адмінам знову увімкнені: власник просив, щоб на кожну покупку
// приходило сповіщення з тим, ХТО саме купує. Шлемо кожному ID з ADMIN_IDS,
// а якщо задано ADMIN_CHAT_ID — ще й у спільний чат/канал адмінів.
function notifyAdmins(text, extra = {}) {
  const targets = [...new Set([...ADMIN_IDS, ...(ADMIN_CHAT_ID ? [ADMIN_CHAT_ID] : [])])];
  return Promise.all(targets.map((id) => sendMessage(id, text, extra))).then(() => {});
}

/**
 * Картка гравця для будь-якого адмінського сповіщення.
 * Головне завдання — щоб адмін з одного погляду розумів, хто це, і міг
 * відкрити діалог у Telegram без пошуку вручну.
 */
function userLine(tgUser, dbUser) {
  const id = tgUser?.id || dbUser?.id;
  const realName = [tgUser?.first_name || dbUser?.firstName, tgUser?.last_name || dbUser?.lastName]
    .filter(Boolean)
    .join(" ");
  const username = tgUser?.username || dbUser?.username;

  const lines = [];
  lines.push(`👤 Нік у клубі: <b>${escapeHtml(dbUser?.nickname || "не вказано")}</b>`);
  lines.push(`🆔 ClubID: <code>${escapeHtml(dbUser?.playerId || "не вказано")}</code>`);
  if (realName) lines.push(`📇 Ім'я в Telegram: ${escapeHtml(realName)}`);
  lines.push(
    username
      ? `💬 Telegram: @${escapeHtml(username)} — <a href="https://t.me/${escapeHtml(username)}">написати</a>`
      : `💬 Telegram: без юзернейму — <a href="tg://user?id=${escapeHtml(id)}">написати</a>`
  );
  lines.push(`🔗 Telegram ID: <code>${escapeHtml(id)}</code>`);
  return lines.join("\n");
}

// Кнопка «Написати гравцю» під сповіщенням: у юзернейма є пряме посилання,
// без юзернейма Telegram відкриває профіль за ID тільки зі спільного чату,
// тому там кнопку не малюємо — у тексті вже є tg://user посилання.
function contactButton(tgUser, dbUser) {
  const username = tgUser?.username || dbUser?.username;
  if (!username) return {};
  return {
    reply_markup: {
      inline_keyboard: [[{ text: "💬 Написати гравцю", url: `https://t.me/${username}` }]],
    },
  };
}

function notifyNewOrder(tgUser, dbUser, order) {
  return notifyAdmins(
    `🛒 <b>Нове замовлення #${order.id}</b>\n\n${userLine(tgUser, dbUser)}\n\n` +
      `📦 Товар: <b>${escapeHtml(order.itemTitle)}</b>\n` +
      `💎 Списано: <b>${order.price} PC</b>\n` +
      `🕒 ${new Date(order.createdAt).toLocaleString("uk-UA")}\n\n` +
      `Видати замовлення можна в адмін-панелі.`,
    contactButton(tgUser, dbUser)
  );
}

function notifyNewCoinRequest(tgUser, dbUser, request) {
  return notifyAdmins(
    `💳 <b>Заявка на купівлю Prime Coin #${request.id}</b>\n\n${userLine(tgUser, dbUser)}\n\n` +
      `💎 Сума: <b>${request.amount} PC</b>\n` +
      `💵 До сплати: <b>${request.payAmount} грн</b>\n\n` +
      `Надішліть гравцю свої реквізити з адмін-панелі.`,
    contactButton(tgUser, dbUser)
  );
}

function notifyNewAchievement(tgUser, dbUser, achievement, categoryTitle) {
  return notifyAdmins(
    `🏆 <b>Заявка на досягнення #${achievement.id}</b>\n\n${userLine(tgUser, dbUser)}\n\n` +
      `🎯 Категорія: <b>${escapeHtml(categoryTitle)}</b>` +
      (achievement.comment ? `\n📝 Коментар: ${escapeHtml(achievement.comment)}` : "") +
      `\n\nПеревірити в адмін-панелі.`,
    contactButton(tgUser, dbUser)
  );
}

function notifyNewRegistration(tgUser, dbUser) {
  return notifyAdmins(
    `✅ <b>Новий гравець зареєструвався</b>\n\n${userLine(tgUser, dbUser)}`,
    contactButton(tgUser, dbUser)
  );
}

function notifyUser(telegramId, text) {
  return sendMessage(telegramId, text);
}

module.exports = {
  ADMIN_IDS,
  ADMIN_CHAT_ID,
  BOT_TOKEN,
  sendMessage,
  userLine,
  contactButton,
  notifyNewRegistration,
  verifyInitData,
  isAdmin,
  notifyAdmins,
  notifyNewOrder,
  notifyNewCoinRequest,
  notifyNewAchievement,
  notifyUser,
  escapeHtml,
};
