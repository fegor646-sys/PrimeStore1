/* ==========================================================
   PRIME STORE — адмін-панель
   ========================================================== */

const tg = window.Telegram?.WebApp;
const root = document.getElementById("root");

const state = {
  page: "orders",
  stats: {},
  orders: [],
  achievements: [],
  coinRequests: [],
  items: [],
  earnGroups: [],
  users: [],
  settings: {},
  log: [],
  totals: [],
  cards: [],
  myCard: null,
  adminId: null,
  logFilter: { adminId: "", q: "" },
};

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n) => Number(n || 0).toLocaleString("uk-UA");

function initData() {
  return tg?.initData || "dev";
}

async function api(path, { method = "GET", body } = {}) {
  const opts = { method, headers: { "Content-Type": "application/json" } };
  let url = path;
  if (method === "GET") url += (path.includes("?") ? "&" : "?") + "initData=" + encodeURIComponent(initData());
  else opts.body = JSON.stringify({ ...(body || {}), initData: initData() });

  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw Object.assign(new Error(data.error || "request_failed"), data);
  return data;
}

function toast(msg, kind = "") {
  const el = document.createElement("div");
  el.className = "toast " + kind;
  el.textContent = msg;
  $("#toastHost").appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function fail(err) {
  toast(err?.error === "not_admin" ? "Немає прав адміністратора" : "Не вдалося виконати дію", "bad");
}

function fmtDateTime(iso) {
  try {
    return new Date(iso).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch (e) {
    return "";
  }
}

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

// Посилання на діалог: із юзернеймом — звичайне t.me, без нього — tg://user?id,
// яке Telegram відкриває у профіль. Так адмін завжди в один тап потрапляє
// в переписку саме з тим гравцем, чия заявка перед ним.
function tgLink(row) {
  const id = row.userId || row.id || row.targetUserId;
  return row.username ? `https://t.me/${row.username}` : `tg://user?id=${id}`;
}

function contactBtn(row, label = "💬 Написати") {
  return `<a class="btn ghost" style="width:auto;padding:8px 14px;text-decoration:none;display:inline-block" href="${esc(
    tgLink(row)
  )}" target="_blank" rel="noopener">${label}</a>`;
}

// Єдиний спосіб показати гравця в панелі: нік і ClubID — головні, Telegram —
// поруч, щоб адмін одразу розумів, ХТО це і як його знайти.
function who(row) {
  const id = row.userId || row.id || row.targetUserId;
  const realName = [row.firstName, row.lastName].filter(Boolean).join(" ");
  return `
    <div class="who">
      <div class="who-main">👤 <b>${esc(row.nickname || "нік не вказано")}</b> · 🆔 ClubID: <code>${esc(
    row.playerId || "—"
  )}</code></div>
      <div class="who-sub">
        ${row.username ? `@${esc(row.username)}` : esc(realName || "без юзернейму")} ·
        TG ID: <code>${esc(id)}</code> ·
        <a href="${esc(tgLink(row))}" target="_blank" rel="noopener">відкрити діалог</a>
      </div>
    </div>`;
}

/* ---------------- сторінки ---------------- */
const PAGES = [
  { id: "orders", title: "Замовлення", badge: () => state.stats.pendingOrders },
  { id: "achievements", title: "Досягнення", badge: () => state.stats.pendingAchievements },
  { id: "coins", title: "Купівля PC", badge: () => state.stats.pendingCoinRequests },
  { id: "items", title: "Товари" },
  { id: "earn", title: "Отримання" },
  { id: "users", title: "Гравці" },
  { id: "log", title: "Журнал" },
  { id: "card", title: "Мої реквізити" },
  { id: "settings", title: "Налаштування" },
];

function renderShell(inner) {
  root.innerHTML = `
    <div class="admin-head">
      <h1>PRIME STORE · АДМІН</h1>
      <a href="index.html">← у магазин</a>
    </div>
    <div class="stats">
      <div class="stat"><b>${fmt(state.stats.users)}</b><span>Гравців</span></div>
      <div class="stat"><b>${fmt(state.stats.coinsInCirculation)}</b><span>PC в обігу</span></div>
      <div class="stat"><b>${fmt(state.stats.activeItems)}</b><span>Товарів у продажу</span></div>
    </div>
    <div class="nav">
      ${PAGES.map((p) => {
        const n = p.badge ? p.badge() : 0;
        return `<button data-page="${p.id}" class="${state.page === p.id ? "active" : ""}">${p.title}${
          n ? `<span class="badge">${n}</span>` : ""
        }</button>`;
      }).join("")}
    </div>
    <div class="panel" id="panel">${inner}</div>`;

  root.querySelectorAll("[data-page]").forEach((b) => {
    b.onclick = () => {
      state.page = b.dataset.page;
      loadPage();
    };
  });
}

const empty = (text) => `<div class="empty">${text}</div>`;

/* ---------------- замовлення ---------------- */
function viewOrders() {
  if (!state.orders.length) return empty("Нових замовлень немає.");
  return state.orders
    .map(
      (o) => `
    <div class="rec">
      <div class="rec-top">
        <div>
          <div class="rec-title">#${o.id} · ${esc(o.itemTitle)}</div>
          <div class="rec-meta">${who(o)}<br/>${fmtDateTime(o.createdAt)} · списано <b>${fmt(o.price)} PC</b></div>
        </div>
        <span class="chip ${o.status}">${esc({ pending: "В обробці", done: "Виконано", canceled: "Скасовано" }[o.status])}</span>
      </div>
      ${
        o.status === "pending"
          ? `<div class="rec-actions">
              <button class="btn" data-order="${o.id}" data-status="done">Видати</button>
              <button class="btn ghost" data-order="${o.id}" data-status="canceled">Скасувати</button>
              ${contactBtn(o)}
            </div>`
          : ""
      }
    </div>`
    )
    .join("");
}

function bindOrders() {
  root.querySelectorAll("[data-order]").forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        await api(`/api/admin/orders/${btn.dataset.order}/status`, { method: "POST", body: { status: btn.dataset.status } });
        toast(btn.dataset.status === "done" ? "Замовлення видано" : "Замовлення скасовано, Prime Coin повернено", "good");
        loadPage();
      } catch (err) {
        btn.disabled = false;
        fail(err);
      }
    };
  });
}

/* ---------------- досягнення ---------------- */
const CATEGORY_TITLES = { combo: "🃏 Комбінація", tournament: "🏆 Турнір", knockouts: "💥 Нокаути", other: "📷 Інше досягнення" };

function viewAchievements() {
  if (!state.achievements.length) return empty("Заявок на перевірці немає.");
  return state.achievements
    .map(
      (a) => `
    <div class="rec">
      <div class="rec-top">
        <div>
          <div class="rec-title">#${a.id} · ${esc(CATEGORY_TITLES[a.category] || a.category)}</div>
          <div class="rec-meta">${who(a)}<br/>${fmtDateTime(a.createdAt)}${
        a.comment ? `<br/>Коментар: ${esc(a.comment)}` : ""
      }</div>
        </div>
        <span class="chip ${a.status}">${esc({ pending: "На перевірці", approved: "Схвалено", rejected: "Відхилено" }[a.status])}</span>
      </div>
      ${a.photo ? `<img class="rec-shot" src="${esc(a.photo)}" alt="Скриншот" />` : ""}
      ${
        a.status === "pending"
          ? `<div class="rec-actions">
              <button class="btn" data-approve="${a.id}">Схвалити й нарахувати</button>
              <button class="btn ghost" data-reject="${a.id}">Відхилити</button>
              ${contactBtn(a)}
            </div>`
          : a.awarded
          ? `<div class="rec-meta">Нараховано: <b>${fmt(a.awarded)} PC</b></div>`
          : ""
      }
    </div>`
    )
    .join("");
}

function bindAchievements() {
  root.querySelectorAll("[data-approve]").forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.approve;
      // Суму адміністратор вказує сам — у ТЗ вона не фіксована і залежить
      // від того, що саме гравець надіслав на скриншоті.
      const sheet = openSheet(`
        <h3>Нарахувати Prime Coin</h3>
        <p class="sheet-sub">Вкажіть, скільки Prime Coin нарахувати гравцю за це досягнення.</p>
        <div class="quick" id="presets">
          ${[10, 25, 40, 50, 100, 150, 180, 200].map((n) => `<button data-n="${n}">${n}</button>`).join("")}
        </div>
        <label class="field"><span>Кількість Prime Coin</span><input type="number" id="amount" value="50" min="0" /></label>
        <label class="field"><span>Підпис в історії гравця</span><input id="title" value="Досягнення підтверджено" /></label>
        <button class="btn" id="save">Схвалити й нарахувати</button>
      `);
      sheet.querySelectorAll("#presets button").forEach((b) => (b.onclick = () => (sheet.querySelector("#amount").value = b.dataset.n)));
      sheet.querySelector("#save").onclick = async (e) => {
        e.target.disabled = true;
        try {
          await api(`/api/admin/achievements/${id}/resolve`, {
            method: "POST",
            body: { status: "approved", amount: sheet.querySelector("#amount").value, title: sheet.querySelector("#title").value },
          });
          closeSheet();
          toast("Досягнення підтверджено", "good");
          loadPage();
        } catch (err) {
          e.target.disabled = false;
          fail(err);
        }
      };
    };
  });

  root.querySelectorAll("[data-reject]").forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        await api(`/api/admin/achievements/${btn.dataset.reject}/resolve`, { method: "POST", body: { status: "rejected" } });
        toast("Заявку відхилено");
        loadPage();
      } catch (err) {
        btn.disabled = false;
        fail(err);
      }
    };
  });
}

/* ---------------- заявки на купівлю PC ---------------- */
function viewCoins() {
  if (!state.coinRequests.length) return empty("Заявок на купівлю Prime Coin немає.");
  return state.coinRequests
    .map(
      (r) => `
    <div class="rec">
      <div class="rec-top">
        <div>
          <div class="rec-title">#${r.id} · ${fmt(r.amount)} PC</div>
          <div class="rec-meta">${who(r)}<br/>${fmtDateTime(r.createdAt)} · до сплати <b>${fmt(r.payAmount)} грн</b></div>
        </div>
        <span class="chip ${r.status}">${esc({ pending: "Очікує оплати", approved: "Оплачено", rejected: "Відхилено" }[r.status])}</span>
      </div>
      ${r.cardText ? `<div class="rec-meta" style="white-space:pre-line;margin-top:8px">📤 Надіслані реквізити:\n${esc(r.cardText)}</div>` : ""}
      ${
        r.status === "pending"
          ? `<div class="rec-actions">
              <button class="btn secondary" data-sendcard="${r.id}">💳 Надіслати мої реквізити</button>
              <button class="btn" data-coin="${r.id}" data-status="approved">Оплату отримано</button>
              <button class="btn ghost" data-coin="${r.id}" data-status="rejected">Відхилити</button>
              ${contactBtn(r)}
            </div>`
          : ""
      }
    </div>`
    )
    .join("");
}

function bindCoins() {
  root.querySelectorAll("[data-coin]").forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        await api(`/api/admin/coin-requests/${btn.dataset.coin}/resolve`, { method: "POST", body: { status: btn.dataset.status } });
        toast(btn.dataset.status === "approved" ? "Prime Coin нараховано" : "Заявку відхилено", "good");
        loadPage();
      } catch (err) {
        btn.disabled = false;
        fail(err);
      }
    };
  });

  root.querySelectorAll("[data-sendcard]").forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        await api(`/api/admin/coin-requests/${btn.dataset.sendcard}/send-card`, { method: "POST" });
        toast("Реквізити надіслано гравцю", "good");
        loadPage();
      } catch (err) {
        btn.disabled = false;
        if (err?.error === "no_card") {
          toast("Спочатку вкажіть свою картку на вкладці «Мої реквізити»", "bad");
          state.page = "card";
          loadPage();
        } else fail(err);
      }
    };
  });
}

/* ---------------- CMS товарів ---------------- */
function viewItems() {
  const list = state.items
    .map(
      (i) => `
    <div class="rec ${i.active ? "" : "hidden-flag"}">
      <div class="item-row">
        <img src="${esc(i.image || "assets/items/vip.svg")}" alt="" />
        <div>
          <div class="rec-title">${esc(i.title)}${i.active ? "" : " · приховано"}</div>
          <div class="rec-meta">${esc(i.subtitle || "")}${i.onSale ? ` · <b style="color:var(--gold)">акція активна</b>` : ""}${
        i.salePrice != null && !i.onSale ? " · акція запланована/завершена" : ""
      }</div>
        </div>
        <div class="price">${i.onSale ? `<span class="old">${fmt(i.basePrice)}</span>` : ""}${fmt(i.price)} PC</div>
      </div>
      <div class="rec-actions">
        <button class="btn secondary" data-edit="${esc(i.id)}">Редагувати</button>
        <button class="btn ghost" data-toggle="${esc(i.id)}">${i.active ? "Приховати" : "Показати"}</button>
        <button class="btn ghost" data-del="${esc(i.id)}">Видалити</button>
      </div>
    </div>`
    )
    .join("");

  return `<div class="toolbar"><button class="btn" id="addItem">+ Новий товар</button></div>${
    list || empty("Товарів поки немає.")
  }`;
}

function itemForm(item) {
  const v = item || { kind: "simple", price: 0, active: true, meta: {} };
  const dt = (s) => (s ? String(s).slice(0, 16) : "");
  return `
    <h3>${item ? "Редагувати товар" : "Новий товар"}</h3>
    <p class="sheet-sub">Зміни з'являються в застосунку одразу після збереження.</p>
    <label class="field"><span>Назва</span><input id="f-title" value="${esc(v.title || "")}" /></label>
    <label class="field"><span>Підпис під назвою</span><input id="f-subtitle" value="${esc(v.subtitle || "")}" /></label>
    <label class="field"><span>Опис (необов'язково)</span><textarea id="f-description">${esc(v.description || "")}</textarea></label>
    <div class="grid2">
      <label class="field"><span>Ціна, PC</span><input type="number" id="f-price" value="${v.basePrice ?? v.price ?? 0}" min="0" /></label>
      <label class="field"><span>Порядок показу</span><input type="number" id="f-order" value="${v.sortOrder ?? 0}" /></label>
    </div>
    <label class="field"><span>Тип картки</span>
      <select id="f-kind">
        <option value="simple"${v.kind === "simple" ? " selected" : ""}>Звичайний товар</option>
        <option value="variant"${v.kind === "variant" ? " selected" : ""}>З вибором номіналу</option>
        <option value="amount"${v.kind === "amount" ? " selected" : ""}>З введенням кількості</option>
        <option value="slot"${v.kind === "slot" ? " selected" : ""}>Прокрут Mystery Slot</option>
      </select></label>
    <div class="section-title"><span class="rhomb">◆</span>Фото товару<span class="rhomb">◆</span></div>
    <img class="preview" id="f-preview" src="${esc(v.image || "assets/items/vip.svg")}" alt="" />
    <div class="toolbar">
      <button type="button" class="btn secondary" id="f-pick">Завантажити фото</button>
      <button type="button" class="btn ghost" id="f-clear">Прибрати фото</button>
    </div>
    <input type="file" id="f-file" accept="image/*" hidden />
    <p class="hint">Фото стискається автоматично. Можна замість завантаження вписати шлях або посилання вручну.</p>
    <label class="field"><span>Шлях або посилання на зображення</span><input id="f-image" value="${esc(v.image || "")}" placeholder="assets/items/vip.svg" /></label>
    <label class="field"><span>Номінали / параметри (JSON, необов'язково)</span>
      <textarea id="f-meta" placeholder='{"variants":[{"label":"110 UAH","price":110}]}'>${esc(
        v.meta && Object.keys(v.meta).length ? JSON.stringify(v.meta, null, 2) : ""
      )}</textarea></label>

    <div class="section-title"><span class="rhomb">◆</span>Акція<span class="rhomb">◆</span></div>
    <p class="hint">Залиште акційну ціну порожньою, щоб вимкнути акцію. Після дати завершення ціна повертається до звичайної автоматично.</p>
    <label class="field"><span>Акційна ціна, PC</span><input type="number" id="f-sale" value="${v.salePrice ?? ""}" min="0" /></label>
    <div class="grid2">
      <label class="field"><span>Початок акції</span><input type="datetime-local" id="f-saleStart" value="${dt(v.saleStart)}" /></label>
      <label class="field"><span>Завершення акції</span><input type="datetime-local" id="f-saleEnd" value="${dt(v.saleEnd)}" /></label>
    </div>
    <label class="field"><span>Статус</span>
      <select id="f-active">
        <option value="1"${v.active ? " selected" : ""}>Активний</option>
        <option value="0"${v.active ? "" : " selected"}>Прихований</option>
      </select></label>
    <button class="btn" id="f-save">Зберегти</button>`;
}

// Стискаємо зображення просто в браузері: з телефона прилітають знімки на 4-6 МБ,
// а в картці товару все одно показується квадрат ~150 px.
function shrinkImage(file, maxSide = 700) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read_failed"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("decode_failed"));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        // PNG зберігає прозорість — вона потрібна іконкам товарів на темному тлі.
        const isPng = /png/i.test(file.type);
        resolve(canvas.toDataURL(isPng ? "image/png" : "image/jpeg", 0.86));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// Вішає завантаження фото на форму товару: кнопка → вибір файла → стиснення →
// відправлення на сервер → у поле шляху підставляється адреса збереженого файла.
function bindImageUpload(sheet) {
  const field = sheet.querySelector("#f-image");
  const preview = sheet.querySelector("#f-preview");
  const file = sheet.querySelector("#f-file");
  const pick = sheet.querySelector("#f-pick");

  const startedWith = field.value;

  field.oninput = () => (preview.src = field.value || "assets/items/vip.svg");
  pick.onclick = () => file.click();

  sheet.querySelector("#f-clear").onclick = () => {
    field.value = "";
    preview.src = "assets/items/vip.svg";
  };

  file.onchange = async () => {
    const chosen = file.files[0];
    if (!chosen) return;
    if (chosen.size > 12 * 1024 * 1024) return toast("Файл занадто великий, оберіть інший", "bad");

    pick.disabled = true;
    pick.textContent = "Завантажуємо…";
    try {
      const image = await shrinkImage(chosen);
      preview.src = image;
      const data = await api("/api/admin/upload", { method: "POST", body: { image, replace: startedWith } });
      field.value = data.path;
      preview.src = data.path + "?v=" + Date.now();
      toast("Фото завантажено", "good");
    } catch (err) {
      preview.src = field.value || "assets/items/vip.svg";
      toast("Не вдалося завантажити фото", "bad");
    } finally {
      pick.disabled = false;
      pick.textContent = "Завантажити фото";
      file.value = "";
    }
  };
}

function collectItemForm(sheet) {
  const get = (id) => sheet.querySelector("#f-" + id).value.trim();
  let meta = {};
  const rawMeta = get("meta");
  if (rawMeta) {
    try {
      meta = JSON.parse(rawMeta);
    } catch (e) {
      toast("Перевірте JSON у полі номіналів", "bad");
      return null;
    }
  }
  const toIso = (val) => (val ? new Date(val).toISOString() : null);
  return {
    title: get("title"),
    subtitle: get("subtitle") || null,
    description: get("description") || null,
    kind: get("kind"),
    price: Number(get("price")) || 0,
    salePrice: get("sale") === "" ? null : Number(get("sale")),
    saleStart: toIso(get("saleStart")),
    saleEnd: toIso(get("saleEnd")),
    image: get("image") || null,
    meta,
    active: get("active") === "1",
    sortOrder: Number(get("order")) || 0,
  };
}

function bindItems() {
  $("#addItem").onclick = () => {
    const sheet = openSheet(itemForm(null));
    bindImageUpload(sheet);
    sheet.querySelector("#f-save").onclick = async (e) => {
      const body = collectItemForm(sheet);
      if (!body) return;
      if (!body.title) return toast("Вкажіть назву", "bad");
      e.target.disabled = true;
      try {
        await api("/api/admin/items", { method: "POST", body });
        closeSheet();
        toast("Товар додано", "good");
        loadPage();
      } catch (err) {
        e.target.disabled = false;
        fail(err);
      }
    };
  };

  root.querySelectorAll("[data-edit]").forEach((btn) => {
    btn.onclick = () => {
      const item = state.items.find((i) => i.id === btn.dataset.edit);
      const sheet = openSheet(itemForm(item));
      bindImageUpload(sheet);
      sheet.querySelector("#f-save").onclick = async (e) => {
        const body = collectItemForm(sheet);
        if (!body) return;
        e.target.disabled = true;
        try {
          await api(`/api/admin/items/${encodeURIComponent(item.id)}`, { method: "PUT", body });
          closeSheet();
          toast("Зміни збережено", "good");
          loadPage();
        } catch (err) {
          e.target.disabled = false;
          fail(err);
        }
      };
    };
  });

  root.querySelectorAll("[data-toggle]").forEach((btn) => {
    btn.onclick = async () => {
      const item = state.items.find((i) => i.id === btn.dataset.toggle);
      btn.disabled = true;
      try {
        await api(`/api/admin/items/${encodeURIComponent(item.id)}`, { method: "PUT", body: { active: !item.active } });
        toast(item.active ? "Товар приховано" : "Товар знову в продажу", "good");
        loadPage();
      } catch (err) {
        btn.disabled = false;
        fail(err);
      }
    };
  });

  root.querySelectorAll("[data-del]").forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm("Видалити товар назавжди? Краще приховати його — тоді історію замовлень буде простіше читати.")) return;
      btn.disabled = true;
      try {
        await api(`/api/admin/items/${encodeURIComponent(btn.dataset.del)}`, { method: "DELETE" });
        toast("Товар видалено");
        loadPage();
      } catch (err) {
        btn.disabled = false;
        fail(err);
      }
    };
  });
}

/* ---------------- екран «Отримання» ---------------- */
// Тут редагується все, що гравець бачить у вкладці «БАЛАНС» під заголовком
// «Як заробляти Prime Coin»: тексти, розділи та рядки з нагородами.
function viewEarn() {
  const s = state.settings;

  const texts = `
    <div class="rec">
      <p class="hint" style="margin-top:0">Тексти екрана «Отримати Prime Coin». Кожен новий рядок у полі — окремий абзац.</p>
      <label class="field"><span>Заголовок розділу</span><input id="e-title" value="${esc(s.earn_title || "")}" /></label>
      <label class="field"><span>Вступний текст</span><textarea id="e-intro" rows="3">${esc(s.earn_intro || "")}</textarea></label>
      <label class="field"><span>Примітка (виводиться після всіх розділів)</span><textarea id="e-notice" rows="5">${esc(
        s.earn_notice || ""
      )}</textarea></label>
      <label class="field"><span>Підсумковий текст</span><textarea id="e-footer" rows="3">${esc(s.earn_footer || "")}</textarea></label>
      <button class="btn" id="saveEarnTexts">Зберегти тексти</button>
    </div>`;

  const groups = state.earnGroups
    .map((g) => {
      const rows = g.items.length
        ? g.items
            .map((it) => {
              const value = it.valueText || (it.amount > 0 ? `${fmt(it.amount)} PC` : "—");
              return `
              <div class="item-row" style="grid-template-columns:1fr auto;padding:8px 0;border-top:1px solid rgba(255,255,255,.08)">
                <div>
                  <div class="rec-title" style="font-size:14px">${esc(it.title)}${
                it.active ? "" : ' <span class="chip pending">приховано</span>'
              }</div>
                </div>
                <div class="price">${esc(value)}</div>
              </div>
              <div class="rec-actions">
                <button class="btn secondary" data-rule-edit="${it.id}">Редагувати</button>
                <button class="btn ghost" data-rule-toggle="${it.id}">${it.active ? "Приховати" : "Показати"}</button>
                <button class="btn ghost" data-rule-del="${it.id}">Видалити</button>
              </div>`;
            })
            .join("")
        : '<div class="rec-meta" style="margin-top:8px">Рядків немає — розділ покаже лише текст.</div>';

      return `
      <div class="rec ${g.active ? "" : "hidden-flag"}">
        <div class="item-row" style="grid-template-columns:1fr auto">
          <div>
            <div class="rec-title">${esc(g.title)}</div>
            <div class="rec-meta">${g.note ? esc(g.note) : "без опису"}${g.active ? "" : " · приховано"}</div>
          </div>
          <div class="price">#${g.sortOrder}</div>
        </div>
        <div class="rec-actions">
          <button class="btn secondary" data-group-edit="${g.id}">Редагувати розділ</button>
          <button class="btn ghost" data-group-add="${g.groupId}">+ Рядок</button>
          <button class="btn ghost" data-group-toggle="${g.id}">${g.active ? "Приховати" : "Показати"}</button>
          <button class="btn ghost" data-group-del="${g.id}">Видалити</button>
        </div>
        ${rows}
      </div>`;
    })
    .join("");

  return `${texts}
    <div class="toolbar"><button class="btn" id="addGroup">+ Новий розділ</button></div>
    ${groups || empty("Розділів поки немає.")}`;
}

function groupForm(group) {
  const v = group || { title: "", note: "", sortOrder: (state.earnGroups.length + 1) * 1 };
  return `
    <h3>${group ? "Редагувати розділ" : "Новий розділ"}</h3>
    <p class="sheet-sub">Розділ — це блок на екрані «Отримати Prime Coin»: заголовок, опис і список нагород.</p>
    <label class="field"><span>Заголовок</span><input id="g-title" value="${esc(v.title)}" placeholder="🎯 Щоденні завдання" /></label>
    <label class="field"><span>Опис (необов'язково)</span><textarea id="g-note" rows="3">${esc(v.note || "")}</textarea></label>
    <label class="field"><span>Порядок</span><input type="number" id="g-order" value="${v.sortOrder || 0}" /></label>
    <button class="btn" id="g-save">Зберегти</button>`;
}

function ruleForm(rule, groupId) {
  const v = rule || { title: "", amount: 0, valueText: "", sortOrder: 0, groupId };
  const options = state.earnGroups
    .map((g) => `<option value="${esc(g.groupId)}"${g.groupId === v.groupId ? " selected" : ""}>${esc(g.title)}</option>`)
    .join("");
  return `
    <h3>${rule ? "Редагувати рядок" : "Новий рядок"}</h3>
    <p class="sheet-sub">Рядок з'явиться на екрані «Отримати Prime Coin» — так додаються нові досягнення, завдання й місії.</p>
    <label class="field"><span>Розділ</span><select id="r-group">${options}</select></label>
    <label class="field"><span>Назва</span><input id="r-title" value="${esc(v.title)}" placeholder="🃏 Каре" /></label>
    <div class="grid2">
      <label class="field"><span>Нагорода, PC</span><input type="number" id="r-amount" value="${v.amount}" min="0" /></label>
      <label class="field"><span>Порядок</span><input type="number" id="r-order" value="${v.sortOrder}" /></label>
    </div>
    <label class="field"><span>Текст замість суми (необов'язково)</span><input id="r-value" value="${esc(
      v.valueText || ""
    )}" placeholder="➡️ 50 PC" /></label>
    <p class="hint">Залиште 0 і порожній текст — рядок буде просто пунктом списку (як в «Акціях»).</p>
    <button class="btn" id="r-save">Зберегти</button>`;
}

function bindEarn() {
  $("#saveEarnTexts").onclick = async (e) => {
    e.target.disabled = true;
    try {
      const data = await api("/api/admin/settings", {
        method: "POST",
        body: {
          settings: {
            earn_title: $("#e-title").value,
            earn_intro: $("#e-intro").value,
            earn_notice: $("#e-notice").value,
            earn_footer: $("#e-footer").value,
          },
        },
      });
      state.settings = data.settings;
      toast("Тексти збережено", "good");
    } catch (err) {
      fail(err);
    } finally {
      e.target.disabled = false;
    }
  };

  const saveGroup = (sheet, id) => async (e) => {
    const title = sheet.querySelector("#g-title").value.trim();
    if (!title) return toast("Вкажіть заголовок", "bad");
    e.target.disabled = true;
    try {
      const body = { title, note: sheet.querySelector("#g-note").value, sortOrder: sheet.querySelector("#g-order").value };
      if (id) await api(`/api/admin/earn-groups/${id}`, { method: "PUT", body });
      else await api("/api/admin/earn-groups", { method: "POST", body });
      closeSheet();
      toast("Збережено", "good");
      loadPage();
    } catch (err) {
      e.target.disabled = false;
      fail(err);
    }
  };

  $("#addGroup").onclick = () => {
    const sheet = openSheet(groupForm(null));
    sheet.querySelector("#g-save").onclick = saveGroup(sheet, null);
  };

  root.querySelectorAll("[data-group-edit]").forEach((btn) => {
    btn.onclick = () => {
      const group = state.earnGroups.find((g) => String(g.id) === btn.dataset.groupEdit);
      const sheet = openSheet(groupForm(group));
      sheet.querySelector("#g-save").onclick = saveGroup(sheet, group.id);
    };
  });

  root.querySelectorAll("[data-group-toggle]").forEach((btn) => {
    btn.onclick = async () => {
      const group = state.earnGroups.find((g) => String(g.id) === btn.dataset.groupToggle);
      try {
        await api(`/api/admin/earn-groups/${group.id}`, { method: "PUT", body: { active: !group.active } });
        loadPage();
      } catch (err) {
        fail(err);
      }
    };
  });

  root.querySelectorAll("[data-group-del]").forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm("Видалити розділ разом з усіма його рядками?")) return;
      try {
        await api(`/api/admin/earn-groups/${btn.dataset.groupDel}`, { method: "DELETE" });
        loadPage();
      } catch (err) {
        fail(err);
      }
    };
  });

  const saveRule = (sheet, id) => async (e) => {
    const title = sheet.querySelector("#r-title").value.trim();
    if (!title) return toast("Вкажіть назву", "bad");
    e.target.disabled = true;
    try {
      const body = {
        title,
        groupId: sheet.querySelector("#r-group").value,
        amount: sheet.querySelector("#r-amount").value,
        valueText: sheet.querySelector("#r-value").value,
        sortOrder: sheet.querySelector("#r-order").value,
      };
      if (id) await api(`/api/admin/earn-rules/${id}`, { method: "PUT", body });
      else await api("/api/admin/earn-rules", { method: "POST", body });
      closeSheet();
      toast("Збережено", "good");
      loadPage();
    } catch (err) {
      e.target.disabled = false;
      fail(err);
    }
  };

  root.querySelectorAll("[data-group-add]").forEach((btn) => {
    btn.onclick = () => {
      const sheet = openSheet(ruleForm(null, btn.dataset.groupAdd));
      sheet.querySelector("#r-save").onclick = saveRule(sheet, null);
    };
  });

  const allRules = state.earnGroups.flatMap((g) => g.items.map((it) => ({ ...it, groupId: g.groupId })));

  root.querySelectorAll("[data-rule-edit]").forEach((btn) => {
    btn.onclick = () => {
      const rule = allRules.find((r) => String(r.id) === btn.dataset.ruleEdit);
      const sheet = openSheet(ruleForm(rule, rule.groupId));
      sheet.querySelector("#r-save").onclick = saveRule(sheet, rule.id);
    };
  });

  root.querySelectorAll("[data-rule-toggle]").forEach((btn) => {
    btn.onclick = async () => {
      const rule = allRules.find((r) => String(r.id) === btn.dataset.ruleToggle);
      try {
        await api(`/api/admin/earn-rules/${rule.id}`, { method: "PUT", body: { active: !rule.active } });
        loadPage();
      } catch (err) {
        fail(err);
      }
    };
  });

  root.querySelectorAll("[data-rule-del]").forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm("Видалити рядок?")) return;
      try {
        await api(`/api/admin/earn-rules/${btn.dataset.ruleDel}`, { method: "DELETE" });
        loadPage();
      } catch (err) {
        fail(err);
      }
    };
  });
}

/* ---------------- гравці та нарахування ---------------- */
function viewUsers() {
  const list = state.users
    .map(
      (u) => `
    <div class="rec">
      <div class="item-row" style="grid-template-columns:1fr auto">
        <div>
          <div class="rec-title">${esc(u.nickname || u.firstName || "Гравець")}${
        u.nickname ? "" : ' <span class="chip pending">без реєстрації</span>'
      }</div>
          <div class="rec-meta">${who(u)}</div>
        </div>
        <div class="price">${fmt(u.balance)} PC</div>
      </div>
      <div class="rec-meta">Зароблено: <b>${fmt(u.totalEarned)} PC</b> · Витрачено: <b>${fmt(u.totalSpent)} PC</b></div>
      <div class="rec-actions">
        <button class="btn secondary" data-accrue="${esc(u.id)}">💎 Баланс</button>
        <button class="btn ghost" data-usermsg="${esc(u.id)}">✉️ Повідомлення</button>
        <button class="btn ghost" data-userlog="${esc(u.id)}">📜 Історія</button>
        ${contactBtn(u)}
      </div>
    </div>`
    )
    .join("");

  return `
    <label class="field"><span>Пошук за ніком, ClubID, юзернеймом або Telegram ID</span><input id="userSearch" placeholder="Почніть вводити…" /></label>
    ${list || empty("Гравців не знайдено.")}`;
}

function bindUsers() {
  const search = $("#userSearch");
  let timer;
  search.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        const data = await api("/api/admin/users?q=" + encodeURIComponent(search.value));
        state.users = data.users;
        const value = search.value;
        renderShell(viewUsers());
        bindUsers();
        const next = $("#userSearch");
        next.value = value;
        next.focus();
      } catch (err) {
        fail(err);
      }
    }, 300);
  };

  root.querySelectorAll("[data-accrue]").forEach((btn) => {
    btn.onclick = () => {
      const userId = btn.dataset.accrue;
      const user = state.users.find((u) => String(u.id) === String(userId)) || {};
      const s = state.settings;

      // Один аркуш на всі операції з балансом: нарахувати, забрати або
      // виставити точне число. Підпис потрапляє і в історію гравця,
      // і в журнал адмінів, тому поле доступне в усіх ручних режимах.
      const sheet = openSheet(`
        <h3>Баланс гравця</h3>
        <p class="sheet-sub">${esc(user.nickname || "Гравець")} · ClubID <b>${esc(user.playerId || "—")}</b><br/>
          Поточний баланс: <b>${fmt(user.balance)} PC</b></p>
        <label class="field"><span>Операція</span>
          <select id="a-mode">
            <option value="add">➕ Нарахувати PC</option>
            <option value="subtract">➖ Забрати PC</option>
            <option value="set">🎯 Встановити точний баланс</option>
            <option value="rake">📊 За рейк (${s.rake_percent || 5}% від суми)</option>
            <option value="deposit">💳 За депозит (${s.deposit_percent || 5}% від суми)</option>
          </select></label>
        <label class="field"><span id="a-label">Кількість Prime Coin</span>
          <input type="number" id="a-value" min="0" value="100" /></label>
        <div class="quick" id="a-presets">
          ${[50, 100, 250, 500, 1000].map((n) => `<button data-n="${n}">${n}</button>`).join("")}
        </div>
        <label class="field" id="a-reason-field"><span>Підпис в історії гравця</span>
          <input id="a-reason" placeholder="Наприклад: компенсація за турнір" /></label>
        <button class="btn" id="a-save">Застосувати</button>
      `);

      const mode = sheet.querySelector("#a-mode");
      const label = sheet.querySelector("#a-label");
      const value = sheet.querySelector("#a-value");

      mode.onchange = () => {
        const texts = {
          add: "Скільки PC нарахувати",
          subtract: "Скільки PC забрати",
          set: "Новий баланс гравця, PC",
          rake: "Сума рейка, грн",
          deposit: "Сума депозиту, грн",
        };
        label.textContent = texts[mode.value];
        sheet.querySelector("#a-reason-field").hidden = mode.value === "rake" || mode.value === "deposit";
        if (mode.value === "set") value.value = user.balance ?? 0;
        if (mode.value === "rake" || mode.value === "deposit") value.value = 1000;
      };

      sheet.querySelectorAll("#a-presets button").forEach((b) => (b.onclick = () => (value.value = b.dataset.n)));

      sheet.querySelector("#a-save").onclick = async (e) => {
        e.target.disabled = true;
        try {
          const data = await api("/api/admin/balance", {
            method: "POST",
            body: {
              targetUserId: userId,
              mode: mode.value,
              value: value.value,
              reason: sheet.querySelector("#a-reason")?.value || undefined,
            },
          });
          closeSheet();
          toast(
            data.coins != null
              ? `Нараховано ${fmt(data.coins)} PC`
              : `Баланс оновлено: ${fmt(data.profile?.balance)} PC`,
            "good"
          );
          loadPage();
        } catch (err) {
          e.target.disabled = false;
          if (err?.error === "insufficient_funds") toast("У гравця недостатньо PC для списання", "bad");
          else if (err?.error === "zero_amount") toast("Вкажіть суму, відмінну від нуля", "bad");
          else fail(err);
        }
      };
    };
  });

  root.querySelectorAll("[data-usermsg]").forEach((btn) => {
    btn.onclick = () => {
      const userId = btn.dataset.usermsg;
      const user = state.users.find((u) => String(u.id) === String(userId)) || {};
      const sheet = openSheet(`
        <h3>Повідомлення гравцю</h3>
        <p class="sheet-sub">Надійде від бота в Telegram гравцю ${esc(user.nickname || "")} (ClubID ${esc(
        user.playerId || "—"
      )}).</p>
        <label class="field"><span>Текст</span><textarea id="m-text" placeholder="Ваше замовлення готове до видачі"></textarea></label>
        <button class="btn" id="m-send">Надіслати</button>
      `);
      sheet.querySelector("#m-send").onclick = async (e) => {
        const text = sheet.querySelector("#m-text").value.trim();
        if (!text) return toast("Введіть текст", "bad");
        e.target.disabled = true;
        try {
          await api("/api/admin/message", { method: "POST", body: { targetUserId: userId, text } });
          closeSheet();
          toast("Повідомлення надіслано", "good");
        } catch (err) {
          e.target.disabled = false;
          fail(err);
        }
      };
    };
  });

  root.querySelectorAll("[data-userlog]").forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        const data = await api(`/api/admin/user/${encodeURIComponent(btn.dataset.userlog)}`);
        btn.disabled = false;
        openSheet(`
          <h3>${esc(data.profile.nickname || "Гравець")}</h3>
          <p class="sheet-sub">ClubID <b>${esc(data.profile.playerId || "—")}</b> · баланс <b>${fmt(
          data.profile.balance
        )} PC</b></p>
          <div class="section-title"><span class="rhomb">◆</span>Дії адміністраторів<span class="rhomb">◆</span></div>
          ${
            data.log.length
              ? `<div class="list">${data.log.map(logLine).join("")}</div>`
              : empty("Адміни ще нічого не робили з цим гравцем.")
          }
          <div class="section-title"><span class="rhomb">◆</span>Рух Prime Coin<span class="rhomb">◆</span></div>
          ${
            data.history.length
              ? `<div class="list">${data.history
                  .map(
                    (t) => `<div class="line">
                      <div class="line-main">
                        <div class="line-title">${esc(t.reason)}</div>
                        <div class="line-sub">${fmtDateTime(t.createdAt)}${
                      t.adminId ? ` · адмін: ${esc(t.adminNickname || t.adminFirstName || t.adminId)}` : ""
                    }</div>
                      </div>
                      <span class="amount ${t.amount > 0 ? "plus" : "minus"}">${t.amount > 0 ? "+" : "−"}${fmt(
                      Math.abs(t.amount)
                    )}</span>
                    </div>`
                  )
                  .join("")}</div>`
              : empty("Операцій немає.")
          }
        `);
      } catch (err) {
        btn.disabled = false;
        fail(err);
      }
    };
  });
}

/* ---------------- журнал дій адміністраторів ---------------- */
const ACTION_LABELS = {
  balance_add: { icon: "➕", title: "Нарахування PC" },
  balance_subtract: { icon: "➖", title: "Списання PC" },
  balance_set: { icon: "🎯", title: "Корекція балансу" },
  accrual_rake: { icon: "📊", title: "Нарахування за рейк" },
  accrual_deposit: { icon: "💳", title: "Нарахування за депозит" },
  order_done: { icon: "✅", title: "Замовлення видано" },
  order_canceled: { icon: "🔴", title: "Замовлення скасовано" },
  order_status: { icon: "🔄", title: "Зміна статусу замовлення" },
  coin_approved: { icon: "💰", title: "Продаж Prime Coin" },
  coin_rejected: { icon: "❌", title: "Продаж відхилено" },
  ach_approved: { icon: "🏆", title: "Досягнення підтверджено" },
  ach_rejected: { icon: "❌", title: "Досягнення відхилено" },
  card_sent: { icon: "📤", title: "Надіслані реквізити" },
  card_updated: { icon: "💳", title: "Оновлені реквізити" },
  card_deleted: { icon: "🗑", title: "Видалені реквізити" },
  message_sent: { icon: "✉️", title: "Повідомлення гравцю" },
};

function logLine(l) {
  const meta = ACTION_LABELS[l.action] || { icon: "•", title: l.action };
  const target = l.targetUserId
    ? `${esc(l.nickname || l.firstName || "Гравець")}${l.playerId ? ` · ClubID ${esc(l.playerId)}` : ""}`
    : "";
  return `<div class="line">
    <div class="line-main">
      <div class="line-title">${meta.icon} ${esc(meta.title)}</div>
      <div class="line-sub">${esc(l.details || "")}</div>
      <div class="line-sub">${fmtDateTime(l.createdAt)} · адмін: <b>${esc(l.adminName || l.adminId)}</b>${
    target ? ` · гравець: ${target}` : ""
  }</div>
    </div>
    ${l.amount ? `<span class="amount ${l.amount > 0 ? "plus" : "minus"}">${l.amount > 0 ? "+" : "−"}${fmt(Math.abs(l.amount))}</span>` : ""}
  </div>`;
}

function viewLog() {
  const totals = state.totals
    .map(
      (t) => `
    <div class="rec">
      <div class="item-row" style="grid-template-columns:1fr auto">
        <div>
          <div class="rec-title">${esc(t.adminName || t.adminId)}</div>
          <div class="rec-meta">Дій усього: <b>${fmt(t.actions)}</b></div>
        </div>
        <div class="price"><span style="color:var(--gold)">+${fmt(t.granted)}</span> / −${fmt(t.taken)} PC</div>
      </div>
      <div class="rec-actions">
        <button class="btn ghost" data-logadmin="${esc(t.adminId)}">Показати тільки цього адміна</button>
      </div>
    </div>`
    )
    .join("");

  return `
    <p class="hint" style="margin-top:0">Кожна дія адміністратора з балансом, замовленням чи заявкою фіксується назавжди: видно, хто саме, кому й що видав або продав.</p>
    <div class="section-title"><span class="rhomb">◆</span>Підсумки по адмінах<span class="rhomb">◆</span></div>
    ${totals || empty("Дій ще не було.")}
    <div class="section-title"><span class="rhomb">◆</span>Стрічка операцій<span class="rhomb">◆</span></div>
    <label class="field"><span>Пошук за ніком гравця, ClubID, адміном або описом</span>
      <input id="logSearch" value="${esc(state.logFilter.q)}" placeholder="Почніть вводити…" /></label>
    ${
      state.logFilter.adminId
        ? `<div class="toolbar"><button class="btn ghost" id="logReset">✕ Показати всіх адмінів</button></div>`
        : ""
    }
    ${state.log.length ? `<div class="list">${state.log.map(logLine).join("")}</div>` : empty("Записів не знайдено.")}`;
}

function bindLog() {
  const search = $("#logSearch");
  let timer;
  search.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.logFilter.q = search.value;
      loadPage().then(() => {
        const next = $("#logSearch");
        if (next) {
          next.value = state.logFilter.q;
          next.focus();
        }
      });
    }, 350);
  };

  root.querySelectorAll("[data-logadmin]").forEach((btn) => {
    btn.onclick = () => {
      state.logFilter.adminId = btn.dataset.logadmin;
      loadPage();
    };
  });

  const reset = $("#logReset");
  if (reset)
    reset.onclick = () => {
      state.logFilter.adminId = "";
      loadPage();
    };
}

/* ---------------- власні реквізити адміна ---------------- */
function viewCard() {
  const c = state.myCard || {};
  const others = state.cards
    .filter((x) => String(x.adminId) !== String(state.adminId))
    .map(
      (x) => `
    <div class="rec">
      <div class="item-row" style="grid-template-columns:1fr auto">
        <div>
          <div class="rec-title">${esc(x.adminName || x.adminId)}</div>
          <div class="rec-meta">${esc(x.cardNumber || "картка не вказана")}${x.cardHolder ? ` · ${esc(x.cardHolder)}` : ""}${
        x.bank ? ` · ${esc(x.bank)}` : ""
      }</div>
        </div>
        <span class="chip ${x.active ? "done" : "canceled"}">${x.active ? "активна" : "вимкнена"}</span>
      </div>
    </div>`
    )
    .join("");

  return `
    <div class="rec">
      <p class="hint" style="margin-top:0">Це <b>ваші особисті</b> реквізити: саме їх бачить гравець, коли ви натискаєте «Надіслати мої реквізити» по заявці на купівлю Prime Coin. Редагувати чужі картки не можна.</p>
      <label class="field"><span>Номер картки</span><input id="c-number" value="${esc(c.cardNumber || "")}" placeholder="0000 0000 0000 0000" /></label>
      <label class="field"><span>Отримувач (ПІБ)</span><input id="c-holder" value="${esc(c.cardHolder || "")}" placeholder="Іваненко Іван" /></label>
      <label class="field"><span>Банк</span><input id="c-bank" value="${esc(c.bank || "")}" placeholder="Monobank / ПриватБанк" /></label>
      <label class="field"><span>Примітка для гравця</span><textarea id="c-note" placeholder="У коментарі до переказу вкажіть свій ClubID">${esc(
        c.note || ""
      )}</textarea></label>
      <label class="field"><span>Статус</span>
        <select id="c-active">
          <option value="1"${c.active === 0 ? "" : " selected"}>Приймаю оплати</option>
          <option value="0"${c.active === 0 ? " selected" : ""}>Тимчасово не приймаю</option>
        </select></label>
      <div class="rec-actions">
        <button class="btn" id="c-save">Зберегти реквізити</button>
        ${c.cardNumber ? '<button class="btn ghost" id="c-del">Видалити</button>' : ""}
      </div>
      ${c.updatedAt ? `<div class="rec-meta">Оновлено: ${fmtDateTime(c.updatedAt)}</div>` : ""}
    </div>
    <div class="section-title"><span class="rhomb">◆</span>Реквізити інших адмінів<span class="rhomb">◆</span></div>
    ${others || empty("Інші адміністратори ще не додали свої картки.")}`;
}

function bindCard() {
  $("#c-save").onclick = async (e) => {
    e.target.disabled = true;
    try {
      const data = await api("/api/admin/cards", {
        method: "POST",
        body: {
          cardNumber: $("#c-number").value,
          cardHolder: $("#c-holder").value,
          bank: $("#c-bank").value,
          note: $("#c-note").value,
          active: $("#c-active").value === "1",
        },
      });
      state.myCard = data.myCard;
      state.cards = data.cards;
      toast("Реквізити збережено", "good");
      loadPage();
    } catch (err) {
      e.target.disabled = false;
      fail(err);
    }
  };

  const del = $("#c-del");
  if (del)
    del.onclick = async () => {
      if (!confirm("Видалити свої реквізити?")) return;
      try {
        await api("/api/admin/cards", { method: "DELETE" });
        state.myCard = null;
        toast("Реквізити видалено");
        loadPage();
      } catch (err) {
        fail(err);
      }
    };
}

/* ---------------- налаштування ---------------- */
function viewSettings() {
  const s = state.settings;
  return `
    <div class="rec">
      <p class="hint" style="margin-top:0">Відсотки застосовуються при нарахуванні за рейк і депозит. Курс використовується для розрахунку суми до сплати при купівлі Prime Coin.</p>
      <div class="grid2">
        <label class="field"><span>% від рейка</span><input type="number" id="s-rake" value="${esc(s.rake_percent)}" /></label>
        <label class="field"><span>% від депозиту</span><input type="number" id="s-deposit" value="${esc(s.deposit_percent)}" /></label>
      </div>
      <label class="field"><span>Курс: 1 Prime Coin = X грн</span><input type="number" step="0.1" id="s-rate" value="${esc(s.coin_rate)}" /></label>
      <label class="field"><span>Назва клубу</span><input id="s-club" value="${esc(s.club_name)}" /></label>
      <label class="field"><span>Текст при купівлі Prime Coin</span><textarea id="s-note">${esc(s.buy_note)}</textarea></label>
      <button class="btn" id="saveSettings">Зберегти налаштування</button>
    </div>`;
}

function bindSettings() {
  $("#saveSettings").onclick = async (e) => {
    e.target.disabled = true;
    try {
      const data = await api("/api/admin/settings", {
        method: "POST",
        body: {
          settings: {
            rake_percent: $("#s-rake").value,
            deposit_percent: $("#s-deposit").value,
            coin_rate: $("#s-rate").value,
            club_name: $("#s-club").value,
            buy_note: $("#s-note").value,
          },
        },
      });
      state.settings = data.settings;
      toast("Налаштування збережено", "good");
    } catch (err) {
      fail(err);
    } finally {
      e.target.disabled = false;
    }
  };
}

/* ---------------- завантаження ---------------- */
async function loadPage() {
  try {
    const overview = await api("/api/admin/overview");
    Object.assign(state, {
      stats: overview.stats,
      orders: overview.orders,
      achievements: overview.achievements,
      coinRequests: overview.coinRequests,
      settings: overview.settings,
      myCard: overview.myCard,
      adminId: overview.adminId,
    });

    if (state.page === "items") state.items = (await api("/api/admin/items")).items;
    if (state.page === "earn") state.earnGroups = (await api("/api/admin/earn")).groups;
    if (state.page === "users") state.users = (await api("/api/admin/users")).users;
    if (state.page === "card") state.cards = (await api("/api/admin/cards")).cards;
    if (state.page === "log") {
      const params = new URLSearchParams();
      if (state.logFilter.adminId) params.set("adminId", state.logFilter.adminId);
      if (state.logFilter.q) params.set("q", state.logFilter.q);
      const data = await api("/api/admin/log" + (params.toString() ? "?" + params : ""));
      state.log = data.log;
      state.totals = data.totals;
    }

    const views = {
      orders: viewOrders,
      achievements: viewAchievements,
      coins: viewCoins,
      items: viewItems,
      earn: viewEarn,
      users: viewUsers,
      log: viewLog,
      card: viewCard,
      settings: viewSettings,
    };
    renderShell(views[state.page]());

    ({
      orders: bindOrders,
      achievements: bindAchievements,
      coins: bindCoins,
      items: bindItems,
      earn: bindEarn,
      users: bindUsers,
      log: bindLog,
      card: bindCard,
      settings: bindSettings,
    }[state.page] || (() => {}))();
  } catch (err) {
    root.innerHTML = `<div class="empty">${
      err?.error === "not_admin"
        ? "У вас немає прав адміністратора.<br/>Додайте свій Telegram ID у змінну ADMIN_IDS."
        : "Відкрийте адмін-панель через Telegram-бота."
    }</div>`;
  }
}

try {
  tg?.ready?.();
  tg?.expand?.();
} catch (e) {}

loadPage();
