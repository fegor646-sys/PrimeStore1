/* ==========================================================
   PRIME STORE — Telegram Mini App
   ========================================================== */

const tg = window.Telegram?.WebApp;
const state = {
  tab: "home",
  profile: null,
  items: [],
  earn: [],
  orders: [],
  achievements: [],
  history: [],
  settings: {},
  categories: [],
  coinRequests: [],
  isAdmin: false,
  loading: true,
};

const $ = (sel) => document.querySelector(sel);
const screen = $("#screen");

function initData() {
  const value = tg?.initData || "";
  return value || "dev"; // "dev" працює лише якщо на сервері задано DEV_USER_ID
}

async function api(path, { method = "GET", body } = {}) {
  const opts = { method, headers: { "Content-Type": "application/json" } };
  let url = path;
  if (method === "GET") {
    url += (path.includes("?") ? "&" : "?") + "initData=" + encodeURIComponent(initData());
  } else {
    opts.body = JSON.stringify({ ...(body || {}), initData: initData() });
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw Object.assign(new Error(data.error || "request_failed"), data);
  return data;
}

/* ---------------- утиліти ---------------- */
const fmt = (n) => Number(n || 0).toLocaleString("uk-UA");

function fmtDate(iso) {
  try {
    return new Date(iso).toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric" });
  } catch (e) {
    return "";
  }
}

function fmtDateTime(iso) {
  try {
    return new Date(iso).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch (e) {
    return "";
  }
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const ORDER_STATUS = {
  pending: { label: "В обробці", icon: "🟡" },
  done: { label: "Виконано", icon: "🟢" },
  canceled: { label: "Скасовано", icon: "🔴" },
};
const REVIEW_STATUS = {
  pending: { label: "На перевірці", icon: "🟡" },
  approved: { label: "Схвалено", icon: "🟢" },
  rejected: { label: "Відхилено", icon: "🔴" },
};

function toast(message, kind = "") {
  const el = document.createElement("div");
  el.className = "toast " + kind;
  el.textContent = message;
  $("#toastHost").appendChild(el);
  setTimeout(() => el.remove(), 2600);
  if (kind === "bad") tg?.HapticFeedback?.notificationOccurred?.("error");
  if (kind === "good") tg?.HapticFeedback?.notificationOccurred?.("success");
}

const ERRORS = {
  insufficient_funds: "Недостатньо Prime Coin на балансі",
  unknown_item: "Товар недоступний",
  amount_too_small: "Сума менша за мінімальну",
  bad_amount: "Вкажіть коректну кількість",
  invalid_init_data: "Відкрийте застосунок через Telegram",
  not_registered: "Спочатку завершіть реєстрацію",
  bad_nickname: "Нік має містити щонайменше 2 символи",
  bad_player_id: "Вкажіть коректний ClubID",
  player_id_taken: "Цей ClubID уже прив'язаний до іншого акаунта. Перевірте номер або зверніться до адміністратора",
};

function showError(err) {
  toast(ERRORS[err?.error] || ERRORS[err?.message] || "Щось пішло не так, спробуйте ще раз", "bad");
}

/* ---------------- шторка ---------------- */
function openSheet(html) {
  const host = $("#sheetHost");
  host.innerHTML = `<div class="backdrop"></div><div class="sheet"><div class="grabber"></div>${html}</div>`;
  requestAnimationFrame(() => host.classList.add("open"));
  host.querySelector(".backdrop").onclick = closeSheet;
  return host.querySelector(".sheet");
}

function closeSheet() {
  const host = $("#sheetHost");
  host.classList.remove("open");
  setTimeout(() => (host.innerHTML = ""), 220);
}

/* ---------------- шапка балансу ---------------- */
function balanceBlock() {
  const p = state.profile || {};
  return `
    <div class="card balance-card">
      <img class="coin" src="assets/coin.png" alt="Prime Coin" />
      <div>
        <div class="balance-label">ВАШ БАЛАНС</div>
        <div class="balance-value">${fmt(p.balance)}</div>
        <div class="balance-unit"><i class="pc-badge">PC</i> Prime Coin</div>
      </div>
    </div>
    <div class="cta-grid">
      <button class="cta secondary" data-act="buy">
        <span class="cta-ico">🛒</span><span>КУПИТИ<small>Prime Coin</small></span>
      </button>
      <button class="cta gold" data-act="earn">
        <span class="cta-ico">💰</span><span>ОТРИМАТИ<small>Prime Coin</small></span>
      </button>
    </div>`;
}

function priceBlock(item) {
  const prefix = item.kind === "variant" || item.kind === "amount" ? '<span class="prefix">ВІД</span>' : "";
  const old = item.onSale ? `<span class="old">${fmt(item.basePrice)}</span>` : "";
  return `<div class="tile-price">${prefix}${old}${fmt(item.price)} <i class="pc-badge">PC</i></div>`;
}

/* ---------------- екран: обов'язкова реєстрація ---------------- */
// Поки нік і ClubID не заповнені, магазин не показуємо взагалі: без цих двох
// полів адміністратор не зможе зіставити замовлення в застосунку з людиною
// за столом. Тому це не «поле в профілі», а вхідні двері застосунку.
function renderRegistration() {
  const p = state.profile || {};
  const tgName = [p.firstName, p.lastName].filter(Boolean).join(" ");

  screen.innerHTML = `
    <div class="card balance-card" style="justify-content:center;margin-bottom:16px">
      <img class="coin" src="assets/coin.png" alt="Prime Coin" />
      <div>
        <div class="balance-label">ЛАСКАВО ПРОСИМО</div>
        <div class="balance-value" style="font-size:22px">PRIME STORE</div>
        <div class="balance-unit">${esc(state.settings.club_name || "PRIME POKER CLUB")}</div>
      </div>
    </div>

    <div class="section-title"><span class="rhomb">◆</span>Реєстрація<span class="rhomb">◆</span></div>
    <div class="card" style="padding:14px 16px;margin-bottom:14px">
      <p class="small" style="line-height:1.6;margin:0">
        Щоб користуватися магазином, вкажіть ваш <b>нік</b> та <b>ClubID</b>.
        Ці дані бачить адміністратор — саме за ними він знаходить вас у клубі,
        нараховує Prime Coin і видає замовлення.
      </p>
    </div>

    <label class="field"><span>Ваш нік у клубі</span>
      <input id="reg-nick" maxlength="32" placeholder="Наприклад: PrimeShark" value="${esc(p.nickname || "")}" /></label>
    <label class="field"><span>ClubID (ваш ігровий ID)</span>
      <input id="reg-club" maxlength="40" placeholder="Наприклад: 1234567" value="${esc(p.playerId || "")}" /></label>

    <div class="card" style="padding:12px 16px;margin:4px 0 14px">
      <div class="small muted" style="line-height:1.6">
        Telegram-акаунт: <b>${esc(tgName || "—")}</b>${p.username ? ` · @${esc(p.username)}` : ""}<br/>
        Прив'язується автоматично — адміністратор зможе написати вам напряму.
      </div>
    </div>

    <button class="btn" id="reg-save">Зареєструватися</button>
    <p class="hint" style="text-align:center;margin-top:10px">Дані можна змінити пізніше у профілі.</p>`;

  screen.querySelector("#reg-save").onclick = async (e) => {
    const nickname = screen.querySelector("#reg-nick").value.trim();
    const playerId = screen.querySelector("#reg-club").value.trim();
    if (nickname.length < 2) return toast("Вкажіть нік (від 2 символів)", "bad");
    if (playerId.length < 2) return toast("Вкажіть ваш ClubID", "bad");

    e.target.disabled = true;
    try {
      const data = await api("/api/register", { method: "POST", body: { nickname, playerId } });
      state.profile = data.profile;
      toast("Реєстрацію завершено", "good");
      state.tab = "home";
      render();
    } catch (err) {
      e.target.disabled = false;
      showError(err);
    }
  };
}

/* ---------------- екран: головна ---------------- */
function renderHome() {
  const tiles = state.items
    .map(
      (item) => `
      <div class="tile ${item.onSale ? "sale" : ""}" data-item="${esc(item.id)}">
        ${item.onSale ? '<span class="sale-flag">АКЦІЯ</span>' : ""}
        <img class="tile-img" src="${esc(item.image || "assets/items/vip.svg")}" alt="${esc(item.title)}" />
        <div class="tile-title">${esc(item.title)}</div>
        ${item.subtitle ? `<div class="tile-sub">${esc(item.subtitle)}</div>` : ""}
        ${priceBlock(item)}
      </div>`
    )
    .join("");

  const rake = state.settings.rake_percent || 5;
  const deposit = state.settings.deposit_percent || 5;

  screen.innerHTML = `
    ${balanceBlock()}
    <div class="section-title"><span class="rhomb">◆</span>Весь асортимент<span class="rhomb">◆</span></div>
    ${tiles ? `<div class="grid">${tiles}</div>` : '<div class="empty">Асортимент поки порожній.<br/>Адміністратор скоро додасть товари.</div>'}
    <div class="info-strip">
      <div class="info-cell"><b>${rake}% ВІД РЕЙКА</b><span>отримуй Prime Coin з кожної роздачі</span></div>
      <div class="info-cell"><b>${deposit}% ВІД ДЕПОЗИТУ</b><span>отримуй Prime Coin з кожного депозиту</span></div>
      <div class="info-cell"><b>ДОСЯГНЕННЯ</b><span>отримуй Prime Coin за ігрові досягнення</span></div>
    </div>`;

  screen.querySelectorAll("[data-item]").forEach((el) => {
    el.onclick = () => openItem(el.dataset.item);
  });
}

/* ---------------- купівля товару ---------------- */
function openItem(id) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return;
  tg?.HapticFeedback?.impactOccurred?.("light");

  let controls = "";
  if (item.kind === "variant") {
    const variants = item.meta.variants || [];
    const discount = item.onSale && item.basePrice > 0 ? item.price / item.basePrice : 1;
    controls = `<div class="quick" id="variants">${variants
      .map(
        (v, i) =>
          `<button data-label="${esc(v.label)}" data-price="${Math.round(v.price * discount)}" class="${i === 0 ? "active" : ""}">${esc(
            v.label
          )}</button>`
      )
      .join("")}</div>`;
  } else if (item.kind === "amount") {
    const min = item.meta.minAmount || 1;
    controls = `<label class="field"><span>Кількість (${esc(item.meta.unit || "шт")}, мінімум ${min})</span>
      <input type="number" id="qty" inputmode="numeric" min="${min}" step="${item.meta.step || 1}" value="${min}" /></label>`;
  }

  const sheet = openSheet(`
    <img class="sheet-hero" src="${esc(item.image || "assets/items/vip.svg")}" alt="" />
    <h3>${esc(item.title)}</h3>
    <p class="sheet-sub">${esc(item.description || item.subtitle || "")}</p>
    ${controls}
    <div class="spread" style="margin-bottom:14px">
      <span class="muted small">До списання</span>
      <span class="amount" id="total">${fmt(item.price)} PC</span>
    </div>
    <button class="btn" id="confirm">Підтвердити покупку</button>
    <button class="btn ghost" id="cancel" style="margin-top:8px">Скасувати</button>
  `);

  let variantLabel = item.meta.variants?.[0]?.label || null;
  const total = sheet.querySelector("#total");

  function recalc() {
    if (item.kind === "variant") {
      const active = sheet.querySelector("#variants button.active");
      total.textContent = fmt(active?.dataset.price || item.price) + " PC";
    } else if (item.kind === "amount") {
      const qty = Math.max(1, Number(sheet.querySelector("#qty").value) || 0);
      total.textContent = fmt(qty * item.price) + " PC";
    }
  }

  sheet.querySelectorAll("#variants button").forEach((btn) => {
    btn.onclick = () => {
      sheet.querySelectorAll("#variants button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      variantLabel = btn.dataset.label;
      recalc();
    };
  });
  sheet.querySelector("#qty")?.addEventListener("input", recalc);
  sheet.querySelector("#cancel").onclick = closeSheet;

  sheet.querySelector("#confirm").onclick = async (e) => {
    e.target.disabled = true;
    try {
      const body = { itemId: item.id };
      if (item.kind === "variant") body.variantLabel = variantLabel;
      if (item.kind === "amount") body.quantity = Number(sheet.querySelector("#qty").value);

      const data = await api("/api/shop/buy", { method: "POST", body });
      Object.assign(state, { profile: data.profile, history: data.history, orders: data.orders });
      closeSheet();
      toast("Замовлення оформлено, очікуйте підтвердження", "good");
      render();
    } catch (err) {
      e.target.disabled = false;
      showError(err);
    }
  };
}

/* ---------------- екран: баланс ---------------- */
// Блок «Як заробляти Prime Coin» — фіксований текст (не з бази), щоб гравець
// завжди бачив повне й консистентне пояснення правил нарахування.
function earnInfoBlock() {
  return `
    <div class="section-title"><span class="rhomb">◆</span>💰 Як заробляти Prime Coin?<span class="rhomb">◆</span></div>
    <div class="card" style="padding:14px 16px;margin-bottom:14px">
      <p class="small" style="line-height:1.6;margin:0">Prime Coin — це внутрішня валюта PRIME CLUB, яку можна обмінювати на ігрові фішки, турнірні квитки, прокрути PRIME Mystery Slot, VIP-статус, фірмовий мерч та інші нагороди в PRIME STORE.</p>
    </div>

    <div class="earn-group">
      <h4>💸 5% від тижневого рейку</h4>
      <p class="small muted" style="line-height:1.5;margin:0 0 8px">Щотижня ви автоматично отримуєте 5% Prime Coin від суми сплаченого рейку.</p>
      <div class="earn-row"><span>Рейк за тиждень — 1 000 грн</span><b>➡️ 50 PC</b></div>
    </div>

    <div class="earn-group">
      <h4>💳 5% від кожного депозиту</h4>
      <p class="small muted" style="line-height:1.5;margin:0 0 8px">За кожне поповнення рахунку ви автоматично отримуєте 5% Prime Coin від суми депозиту.</p>
      <div class="earn-row"><span>Депозит — 1 000 грн</span><b>➡️ 50 PC</b></div>
    </div>

    <div class="earn-group">
      <h4>♠️ Покерні комбінації — Hold'em</h4>
      <div class="earn-row"><span>🃏 Каре</span><b>50 PC</b></div>
      <div class="earn-row"><span>🃏 Стріт-флеш</span><b>180 PC</b></div>
      <div class="earn-row"><span>🃏 Роял-флеш</span><b>200 PC</b></div>
    </div>

    <div class="earn-group">
      <h4>♠️ Покерні комбінації — Omaha</h4>
      <div class="earn-row"><span>🃏 Каре</span><b>40 PC</b></div>
      <div class="earn-row"><span>🃏 Стріт-флеш</span><b>180 PC</b></div>
      <div class="earn-row"><span>🃏 Роял-флеш</span><b>150 PC</b></div>
    </div>

    <div class="earn-group">
      <h4>🏆 Турнірні досягнення</h4>
      <div class="earn-row"><span>💥 Кожен нокаут</span><b>10 PC</b></div>
      <div class="earn-row"><span>💰 Потрапляння в призову зону (ITM)</span><b>10 PC</b></div>
      <div class="earn-row"><span>🎯 Фінальний стіл</span><b>25 PC</b></div>
      <div class="earn-row"><span>🥇 Перемога в турнірі</span><b>100 PC</b></div>
    </div>

    <div class="card" style="padding:14px 16px;margin-bottom:14px">
      <p class="small" style="line-height:1.6;margin:0 0 8px"><b>⚠️ Prime Coin за покерні комбінації та турнірні досягнення не нараховуються автоматично.</b></p>
      <p class="small muted" style="line-height:1.6;margin:0 0 6px">Для отримання нагороди необхідно через бот:</p>
      <p class="small muted" style="line-height:1.6;margin:0">📸 завантажити скріншот досягнення;<br/>✅ дочекатися перевірки адміністрацією.</p>
      <p class="small muted" style="line-height:1.6;margin:8px 0 0">Після підтвердження Prime Coin будуть зараховані на ваш баланс.</p>
    </div>

    <div class="earn-group">
      <h4>🎁 Акції та спеціальні події</h4>
      <p class="small muted" style="line-height:1.5;margin:0 0 6px">Prime Coin також можна буде отримувати за участь у:</p>
      <ul class="small muted" style="margin:0 0 4px;padding-left:18px;line-height:1.7">
        <li>святкових акціях;</li>
        <li>конкурсах;</li>
        <li>спеціальних місіях;</li>
        <li>турнірних серіях;</li>
        <li>інших активностях PRIME CLUB.</li>
      </ul>
    </div>

    <div class="card" style="padding:14px 16px;margin-bottom:14px">
      <p class="small" style="line-height:1.6;margin:0">💎 Грайте, виконуйте досягнення, беріть участь в акціях, накопичуйте Prime Coin та обмінюйте їх на нагороди у PRIME STORE!</p>
    </div>`;
}

// Заявки на купівлю Prime Coin: щойно адмін надішле свої реквізити, вони
// з'являються тут разом із сумою — гравцю не треба шукати їх у переписці.
function coinRequestsBlock() {
  const list = (state.coinRequests || []).filter((r) => r.status === "pending" || r.cardText);
  if (!list.length) return "";
  const STATUS = {
    pending: { label: "Очікує оплати", icon: "🟡" },
    approved: { label: "Оплачено", icon: "🟢" },
    rejected: { label: "Відхилено", icon: "🔴" },
  };
  return `
    <div class="section-title"><span class="rhomb">◆</span>Заявки на купівлю Prime Coin<span class="rhomb">◆</span></div>
    <div class="list">
      ${list
        .map((r) => {
          const st = STATUS[r.status] || STATUS.pending;
          return `<div class="line" style="display:block">
            <div class="spread">
              <div class="line-main">
                <div class="line-title">Заявка #${r.id} · ${fmt(r.amount)} PC</div>
                <div class="line-sub">${fmtDateTime(r.createdAt)} · ${st.icon} ${st.label}</div>
              </div>
              <span class="amount">${fmt(r.payAmount)} грн</span>
            </div>
            ${
              r.cardText
                ? `<div class="card" style="padding:10px 12px;margin-top:10px">
                     <div class="small" style="white-space:pre-line;line-height:1.6">${esc(r.cardText)}</div>
                     <button class="btn ghost" style="margin-top:8px" data-copy="${esc(r.cardText)}">Скопіювати реквізити</button>
                   </div>`
                : '<div class="small muted" style="margin-top:8px">Очікуйте — адміністратор надішле реквізити для оплати.</div>'
            }
          </div>`;
        })
        .join("")}
    </div>`;
}

function renderBalance() {
  const p = state.profile || {};
  screen.innerHTML = `
    ${balanceBlock()}
    ${coinRequestsBlock()}
    ${earnInfoBlock()}
    <button class="btn" id="sendAchievement">Відправити досягнення</button>
    <div class="section-title"><span class="rhomb">◆</span>Мої заявки<span class="rhomb">◆</span></div>
    ${
      state.achievements.length
        ? `<div class="list">${state.achievements
            .map((a) => {
              const cat = state.categories.find((c) => c.id === a.category);
              const st = REVIEW_STATUS[a.status] || REVIEW_STATUS.pending;
              return `<div class="line">
                <div class="line-main">
                  <div class="line-title">${cat?.icon || "🏅"} ${esc(cat?.title || a.category)}</div>
                  <div class="line-sub">${fmtDateTime(a.createdAt)} · ${st.icon} ${st.label}</div>
                </div>
                ${a.awarded > 0 ? `<span class="amount plus">+${fmt(a.awarded)}</span>` : ""}
              </div>`;
            })
            .join("")}</div>`
        : '<div class="empty">Заявок поки немає. Відправте перше досягнення й отримайте Prime Coin.</div>'
    }`;

  screen.querySelector("#sendAchievement").onclick = openAchievementForm;

  screen.querySelectorAll("[data-copy]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copy);
        toast("Реквізити скопійовано", "good");
      } catch (e) {
        toast("Скопіюйте вручну", "bad");
      }
    };
  });
}

/* ---------------- купівля Prime Coin ---------------- */
function openBuyCoins() {
  const rate = Number(state.settings.coin_rate) || 1;
  const sheet = openSheet(`
    <h3>Купити Prime Coin</h3>
    <p class="sheet-sub">${esc(state.settings.buy_note || "")}</p>
    <div class="quick" id="presets">
      ${[100, 300, 500, 1000, 2500].map((n) => `<button data-n="${n}">${fmt(n)}</button>`).join("")}
    </div>
    <label class="field"><span>Кількість Prime Coin</span>
      <input type="number" id="coins" inputmode="numeric" min="1" value="500" /></label>
    <div class="spread" style="margin-bottom:14px">
      <span class="muted small">До сплати</span>
      <span class="amount" id="pay">${fmt(500 * rate)} грн</span>
    </div>
    <button class="btn" id="send">Оформити заявку</button>
    <button class="btn ghost" id="cancel" style="margin-top:8px">Скасувати</button>
  `);

  const input = sheet.querySelector("#coins");
  const pay = sheet.querySelector("#pay");
  const recalc = () => (pay.textContent = fmt(Math.max(0, Number(input.value) || 0) * rate) + " грн");

  input.oninput = recalc;
  sheet.querySelectorAll("#presets button").forEach((b) => {
    b.onclick = () => {
      input.value = b.dataset.n;
      recalc();
    };
  });
  sheet.querySelector("#cancel").onclick = closeSheet;
  sheet.querySelector("#send").onclick = async (e) => {
    e.target.disabled = true;
    try {
      const data = await api("/api/coins/request", { method: "POST", body: { amount: Number(input.value) } });
      state.coinRequests = data.coinRequests || state.coinRequests;
      closeSheet();
      toast("Заявку відправлено адміністратору", "good");
      state.tab = "balance";
      render();
    } catch (err) {
      e.target.disabled = false;
      showError(err);
    }
  };
}

/* ---------------- форма досягнення ---------------- */
function openAchievementForm() {
  const sheet = openSheet(`
    <h3>Відправити досягнення</h3>
    <p class="sheet-sub">Оберіть категорію, додайте скриншот — адміністратор перевірить заявку та нарахує Prime Coin.</p>
    <div class="cat-grid" id="cats">
      ${state.categories
        .map(
          (c, i) => `<div class="cat ${i === 0 ? "active" : ""}" data-cat="${esc(c.id)}"><span class="ico">${c.icon}</span>${esc(
            c.title
          )}</div>`
        )
        .join("")}
    </div>
    <div style="height:14px"></div>
    <img class="preview" id="preview" hidden alt="" />
    <label class="field"><span>Скриншот (необов'язково, до 5 МБ)</span>
      <input type="file" id="photo" accept="image/*" /></label>
    <label class="field"><span>Коментар (необов'язково)</span>
      <textarea id="comment" placeholder="Наприклад: каре на NL25, стіл Prime 4"></textarea></label>
    <button class="btn" id="send">Відправити заявку</button>
    <button class="btn ghost" id="cancel" style="margin-top:8px">Скасувати</button>
  `);

  let category = state.categories[0]?.id;
  let photo = null;

  sheet.querySelectorAll("[data-cat]").forEach((el) => {
    el.onclick = () => {
      sheet.querySelectorAll("[data-cat]").forEach((x) => x.classList.remove("active"));
      el.classList.add("active");
      category = el.dataset.cat;
    };
  });

  sheet.querySelector("#photo").onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return toast("Файл більший за 5 МБ, оберіть інший", "bad");
    const reader = new FileReader();
    reader.onload = () => {
      photo = reader.result;
      const preview = sheet.querySelector("#preview");
      preview.src = photo;
      preview.hidden = false;
    };
    reader.readAsDataURL(file);
  };

  sheet.querySelector("#cancel").onclick = closeSheet;
  sheet.querySelector("#send").onclick = async (e) => {
    e.target.disabled = true;
    try {
      const data = await api("/api/achievements", {
        method: "POST",
        body: { category, comment: sheet.querySelector("#comment").value, photo },
      });
      state.achievements = data.achievements;
      closeSheet();
      toast("Заявку відправлено на перевірку", "good");
      render();
    } catch (err) {
      e.target.disabled = false;
      showError(err);
    }
  };
}

/* ---------------- екран: акції ---------------- */
function renderPromos() {
  const sale = state.items.filter((i) => i.onSale);
  screen.innerHTML = `
    <div class="section-title"><span class="rhomb">◆</span>Акції<span class="rhomb">◆</span></div>
    ${
      sale.length
        ? `<div class="grid">${sale
            .map(
              (item) => `
        <div class="tile sale" data-item="${esc(item.id)}">
          <span class="sale-flag">АКЦІЯ</span>
          <img class="tile-img" src="${esc(item.image)}" alt="" />
          <div class="tile-title">${esc(item.title)}</div>
          <div class="tile-sub">${item.saleEnd ? "до " + fmtDate(item.saleEnd) : "безстроково"}</div>
          ${priceBlock(item)}
        </div>`
            )
            .join("")}</div>`
        : '<div class="empty">Зараз активних акцій немає.<br/>Заходьте пізніше — ми регулярно знижуємо ціни.</div>'
    }
    <div class="section-title"><span class="rhomb">◆</span>Мої замовлення<span class="rhomb">◆</span></div>
    ${
      state.orders.length
        ? `<div class="list">${state.orders
            .map((o) => {
              const st = ORDER_STATUS[o.status] || ORDER_STATUS.pending;
              return `<div class="line">
                <div class="line-main">
                  <div class="line-title">${esc(o.itemTitle)}</div>
                  <div class="line-sub">${fmtDateTime(o.createdAt)} · ${st.icon} ${st.label}</div>
                </div>
                <span class="amount minus">−${fmt(o.price)}</span>
              </div>`;
            })
            .join("")}</div>`
        : '<div class="empty">Замовлень поки немає.</div>'
    }`;

  screen.querySelectorAll("[data-item]").forEach((el) => (el.onclick = () => openItem(el.dataset.item)));
}

/* ---------------- екран: історія ---------------- */
function renderHistory() {
  screen.innerHTML = `
    <div class="section-title"><span class="rhomb">◆</span>Історія операцій<span class="rhomb">◆</span></div>
    ${
      state.history.length
        ? `<div class="list">${state.history
            .map(
              (t) => `<div class="line">
                <div class="line-main">
                  <div class="line-title">${esc(t.reason)}</div>
                  <div class="line-sub">${fmtDateTime(t.createdAt)}</div>
                </div>
                <span class="amount ${t.amount > 0 ? "plus" : "minus"}">${t.amount > 0 ? "+" : "−"}${fmt(Math.abs(t.amount))}</span>
              </div>`
            )
            .join("")}</div>`
        : '<div class="empty">Операцій поки немає.<br/>Отримайте перші Prime Coin — і вони з\'являться тут.</div>'
    }`;
}

/* ---------------- екран: профіль ---------------- */
function renderProfile() {
  const p = state.profile || {};
  screen.innerHTML = `
    <div class="section-title"><span class="rhomb">◆</span>Особистий кабінет<span class="rhomb">◆</span></div>
    <div class="card balance-card" style="margin-bottom:12px">
      <img class="coin" src="assets/coin.png" alt="" />
      <div>
        <div class="balance-label">ПОТОЧНИЙ БАЛАНС</div>
        <div class="balance-value">${fmt(p.balance)}</div>
        <div class="balance-unit"><i class="pc-badge">PC</i> Prime Coin</div>
      </div>
    </div>
    <div class="stat-grid">
      <div class="stat"><b>${fmt(p.totalEarned)}</b><span>Всього зароблено</span></div>
      <div class="stat"><b>${fmt(p.totalSpent)}</b><span>Всього витрачено</span></div>
      <div class="stat"><b>${fmt(p.ordersDone)}</b><span>Виконано замовлень</span></div>
      <div class="stat"><b>${fmt(p.achievementsApproved)}</b><span>Досягнень підтверджено</span></div>
    </div>
    <div class="line" style="margin-top:12px">
      <div class="line-main">
        <div class="line-title">Дата реєстрації</div>
        <div class="line-sub">${fmtDate(p.createdAt)}</div>
      </div>
    </div>
    <div class="line" style="margin-top:8px">
      <div class="line-main">
        <div class="line-title">Нік у клубі</div>
        <div class="line-sub">${esc(p.nickname || "не вказано")}</div>
      </div>
    </div>
    <div class="line" style="margin-top:8px">
      <div class="line-main">
        <div class="line-title">ClubID</div>
        <div class="line-sub">${esc(p.playerId || "не вказано")}</div>
      </div>
      <button class="btn ghost" style="width:auto;padding:8px 14px" id="editId">Змінити</button>
    </div>
    <div class="line" style="margin-top:8px">
      <div class="line-main">
        <div class="line-title">Telegram</div>
        <div class="line-sub">${p.username ? "@" + esc(p.username) : esc([p.firstName, p.lastName].filter(Boolean).join(" ") || "—")} · ID ${esc(p.id)}</div>
      </div>
    </div>
    ${state.isAdmin ? '<a class="btn secondary" style="display:block;text-align:center;text-decoration:none;margin-top:14px" href="admin.html">Адмін-панель</a>' : ""}
  `;

  screen.querySelector("#editId").onclick = () => {
    const sheet = openSheet(`
      <h3>Мої дані в клубі</h3>
      <p class="sheet-sub">За ніком і ClubID адміністратор знаходить вас у клубі: видає замовлення та нараховує Prime Coin.</p>
      <label class="field"><span>Нік у клубі</span><input id="nick" value="${esc(state.profile.nickname || "")}" maxlength="32" /></label>
      <label class="field"><span>ClubID</span><input id="pid" value="${esc(state.profile.playerId || "")}" maxlength="40" /></label>
      <button class="btn" id="save">Зберегти</button>
    `);
    sheet.querySelector("#save").onclick = async (e) => {
      e.target.disabled = true;
      try {
        const data = await api("/api/register", {
          method: "POST",
          body: { nickname: sheet.querySelector("#nick").value, playerId: sheet.querySelector("#pid").value },
        });
        state.profile = data.profile;
        closeSheet();
        toast("Збережено", "good");
        render();
      } catch (err) {
        e.target.disabled = false;
        showError(err);
      }
    };
  };
}

/* ---------------- навігація ---------------- */
const TABS = [
  { id: "home", label: "ГОЛОВНА", icon: '<path d="M3 10.5 12 3l9 7.5V21H3z"/>' },
  { id: "balance", label: "БАЛАНС", icon: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M9 10h6"/>' },
  { id: "promos", label: "АКЦІЇ", icon: '<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M3 12h18M12 8v13M12 8c-3 0-5-4-1-4 2 0 1 4 1 4zm0 0c3 0 5-4 1-4-2 0-1 4-1 4z"/>' },
  { id: "history", label: "ІСТОРІЯ", icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>' },
  { id: "profile", label: "ПРОФІЛЬ", icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>' },
];

function renderTabs() {
  $("#tabbar").innerHTML = TABS.map(
    (t) => `<button class="tab ${state.tab === t.id ? "active" : ""}" data-tab="${t.id}">
      <span class="tab-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${t.icon}</svg></span>
      ${t.label}
    </button>`
  ).join("");

  $("#tabbar").querySelectorAll("[data-tab]").forEach((btn) => {
    btn.onclick = () => {
      state.tab = btn.dataset.tab;
      tg?.HapticFeedback?.selectionChanged?.();
      render();
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
  });
}

function render() {
  if (state.loading) {
    screen.innerHTML = '<div class="loader">ЗАВАНТАЖЕННЯ…</div>';
    return;
  }

  // Незареєстрованому не показуємо ні вкладки, ні магазин — лише форму.
  if (state.profile && !state.profile.registered) {
    renderRegistration();
    $("#tabbar").innerHTML = "";
    $("#bellDot").hidden = true;
    return;
  }

  ({
    home: renderHome,
    balance: renderBalance,
    promos: renderPromos,
    history: renderHistory,
    profile: renderProfile,
  }[state.tab] || renderHome)();

  renderTabs();

  screen.querySelectorAll('[data-act="buy"]').forEach((b) => (b.onclick = openBuyCoins));
  screen.querySelectorAll('[data-act="earn"]').forEach(
    (b) =>
      (b.onclick = () => {
        state.tab = "balance";
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      })
  );

  const pendingCount =
    state.orders.filter((o) => o.status === "pending").length +
    state.achievements.filter((a) => a.status === "pending").length;
  $("#bellDot").hidden = pendingCount === 0;
}

/* ---------------- старт ---------------- */
async function boot() {
  try {
    tg?.ready?.();
    tg?.expand?.();
    if (tg?.setHeaderColor) tg.setHeaderColor("#05010D");
    if (tg?.setBackgroundColor) tg.setBackgroundColor("#05010D");
  } catch (e) {}

  render();
  try {
    const data = await api("/api/state");
    Object.assign(state, data, { loading: false });
    render();
  } catch (err) {
    state.loading = false;
    screen.innerHTML = `<div class="empty">Не вдалося завантажити дані.<br/>${
      err?.error === "invalid_init_data" ? "Відкрийте застосунок через бота в Telegram." : "Перевірте з'єднання та спробуйте знову."
    }</div>`;
  }
}

$("#bellBtn").onclick = () => {
  const pending = [
    ...state.orders.filter((o) => o.status === "pending").map((o) => `🟡 Замовлення «${o.itemTitle}» в обробці`),
    ...state.achievements.filter((a) => a.status === "pending").map(() => "🟡 Заявка на досягнення перевіряється"),
  ];
  openSheet(`
    <h3>Сповіщення</h3>
    <p class="sheet-sub">Статуси ваших активних заявок.</p>
    ${
      pending.length
        ? `<div class="list">${pending.map((t) => `<div class="line"><div class="line-main"><div class="line-title">${esc(t)}</div></div></div>`).join("")}</div>`
        : '<div class="empty">Активних заявок немає.</div>'
    }
  `);
};

$("#menuBtn").onclick = () => {
  openSheet(`
    <h3>${esc(state.settings.club_name || "PRIME POKER CLUB")}</h3>
    <p class="sheet-sub">Екосистема лояльності PRIME: отримуйте Prime Coin за гру та обмінюйте їх на фішки, квитки, VIP-статус і фірмовий мерч.</p>
    <div class="list">
      <div class="line"><div class="line-main"><div class="line-title">${state.settings.rake_percent || 5}% від рейка</div><div class="line-sub">нараховується щотижня</div></div></div>
      <div class="line"><div class="line-main"><div class="line-title">${state.settings.deposit_percent || 5}% від депозиту</div><div class="line-sub">нараховується автоматично</div></div></div>
      <div class="line"><div class="line-main"><div class="line-title">Курс купівлі</div><div class="line-sub">1 Prime Coin = ${state.settings.coin_rate || 1} грн</div></div></div>
    </div>
  `);
};

boot();
