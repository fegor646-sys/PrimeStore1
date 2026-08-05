// Довідник способів отримати Prime Coin. Це лише СІД для першого запуску —
// далі і розділи, і рядки, і тексти екрана «Отримати Prime Coin»
// повністю редагуються в адмінці (вкладка «Отримання»).

// Розділи екрана. Кожен має заголовок і необов'язковий пояснювальний текст.
const EARN_GROUP_SEED = [
  {
    groupId: "rake",
    title: "💸 5% від тижневого рейку",
    note: "Щотижня ви автоматично отримуєте 5% Prime Coin від суми сплаченого рейку.",
    sortOrder: 1,
  },
  {
    groupId: "deposit",
    title: "💳 5% від кожного депозиту",
    note: "За кожне поповнення рахунку ви автоматично отримуєте 5% Prime Coin від суми депозиту.",
    sortOrder: 2,
  },
  { groupId: "holdem", title: "♠️ Покерні комбінації — Hold'em", note: "", sortOrder: 3 },
  { groupId: "omaha", title: "♠️ Покерні комбінації — Omaha", note: "", sortOrder: 4 },
  { groupId: "tournament", title: "🏆 Турнірні досягнення", note: "", sortOrder: 5 },
  {
    groupId: "promo",
    title: "🎁 Акції та спеціальні події",
    note: "Prime Coin також можна буде отримувати за участь у:",
    sortOrder: 6,
  },
];

// Рядки розділів. valueText — довільний текст замість «N PC»
// (порожній рядок = показуємо суму; 0 і без тексту = просто пункт списку).
const EARN_SEED = [
  // --- Автоматичні нарахування ---
  { code: "auto-rake", groupId: "rake", groupTitle: "💸 5% від тижневого рейку", groupOrder: 1, title: "Рейк за тиждень — 1 000 грн", amount: 50, valueText: "➡️ 50 PC", sortOrder: 1 },
  { code: "auto-deposit", groupId: "deposit", groupTitle: "💳 5% від кожного депозиту", groupOrder: 2, title: "Депозит — 1 000 грн", amount: 50, valueText: "➡️ 50 PC", sortOrder: 1 },

  // --- Hold'em ---
  { code: "holdem-quads", groupId: "holdem", groupTitle: "♠️ Покерні комбінації — Hold'em", groupOrder: 3, title: "🃏 Каре", amount: 50, sortOrder: 1 },
  { code: "holdem-sf", groupId: "holdem", groupTitle: "♠️ Покерні комбінації — Hold'em", groupOrder: 3, title: "🃏 Стріт-флеш", amount: 180, sortOrder: 2 },
  { code: "holdem-rf", groupId: "holdem", groupTitle: "♠️ Покерні комбінації — Hold'em", groupOrder: 3, title: "🃏 Роял-флеш", amount: 200, sortOrder: 3 },

  // --- Omaha ---
  { code: "omaha-quads", groupId: "omaha", groupTitle: "♠️ Покерні комбінації — Omaha", groupOrder: 4, title: "🃏 Каре", amount: 40, sortOrder: 1 },
  { code: "omaha-sf", groupId: "omaha", groupTitle: "♠️ Покерні комбінації — Omaha", groupOrder: 4, title: "🃏 Стріт-флеш", amount: 180, sortOrder: 2 },
  { code: "omaha-rf", groupId: "omaha", groupTitle: "♠️ Покерні комбінації — Omaha", groupOrder: 4, title: "🃏 Роял-флеш", amount: 150, sortOrder: 3 },

  // --- Турнірні досягнення ---
  { code: "tour-ko", groupId: "tournament", groupTitle: "🏆 Турнірні досягнення", groupOrder: 5, title: "💥 Кожен нокаут", amount: 10, sortOrder: 1 },
  { code: "tour-itm", groupId: "tournament", groupTitle: "🏆 Турнірні досягнення", groupOrder: 5, title: "💰 Потрапляння в призову зону (ITM)", amount: 10, sortOrder: 2 },
  { code: "tour-ft", groupId: "tournament", groupTitle: "🏆 Турнірні досягнення", groupOrder: 5, title: "🎯 Фінальний стіл", amount: 25, sortOrder: 3 },
  { code: "tour-win", groupId: "tournament", groupTitle: "🏆 Турнірні досягнення", groupOrder: 5, title: "🥇 Перемога в турнірі", amount: 100, sortOrder: 4 },

  // --- Акції (пункти без суми) ---
  { code: "promo-holidays", groupId: "promo", groupTitle: "🎁 Акції та спеціальні події", groupOrder: 6, title: "святкових акціях", amount: 0, sortOrder: 1 },
  { code: "promo-contests", groupId: "promo", groupTitle: "🎁 Акції та спеціальні події", groupOrder: 6, title: "конкурсах", amount: 0, sortOrder: 2 },
  { code: "promo-missions", groupId: "promo", groupTitle: "🎁 Акції та спеціальні події", groupOrder: 6, title: "спеціальних місіях", amount: 0, sortOrder: 3 },
  { code: "promo-series", groupId: "promo", groupTitle: "🎁 Акції та спеціальні події", groupOrder: 6, title: "турнірних серіях", amount: 0, sortOrder: 4 },
  { code: "promo-other", groupId: "promo", groupTitle: "🎁 Акції та спеціальні події", groupOrder: 6, title: "інших активностях PRIME CLUB", amount: 0, sortOrder: 5 },
];

// Категорії заявок на досягнення (екран «Відправити досягнення»).
const ACHIEVEMENT_CATEGORIES = [
  { id: "combo", title: "Комбінація", icon: "🃏" },
  { id: "tournament", title: "Турнір", icon: "🏆" },
  { id: "knockouts", title: "Нокаути", icon: "💥" },
  { id: "other", title: "Інше досягнення", icon: "📷" },
];

// Налаштування, які адмін може змінювати на льоту, без релізу.
const DEFAULT_SETTINGS = {
  rake_percent: "5",
  deposit_percent: "5",
  coin_rate: "1", // 1 Prime Coin = 1 грн при купівлі
  club_name: "PRIME POKER CLUB",
  buy_note: "Після оформлення заявки з вами зв'яжеться адміністратор для оплати. Prime Coin нараховуються автоматично після підтвердження.",

  // Тексти екрана «Отримати Prime Coin» — редагуються у вкладці «Отримання».
  earn_title: "💰 Як заробляти Prime Coin?",
  earn_intro:
    "Prime Coin — це внутрішня валюта PRIME CLUB, яку можна обмінювати на ігрові фішки, турнірні квитки, прокрути PRIME Mystery Slot, VIP-статус, фірмовий мерч та інші нагороди в PRIME STORE.",
  earn_notice:
    "⚠️ Prime Coin за покерні комбінації та турнірні досягнення не нараховуються автоматично.\nДля отримання нагороди необхідно через бот:\n📸 завантажити скріншот досягнення;\n✅ дочекатися перевірки адміністрацією.\nПісля підтвердження Prime Coin будуть зараховані на ваш баланс.",
  earn_footer:
    "💎 Грайте, виконуйте досягнення, беріть участь в акціях, накопичуйте Prime Coin та обмінюйте їх на нагороди у PRIME STORE!",
};

module.exports = { EARN_SEED, EARN_GROUP_SEED, ACHIEVEMENT_CATEGORIES, DEFAULT_SETTINGS };
