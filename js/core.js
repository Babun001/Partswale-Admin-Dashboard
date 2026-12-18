/* ════════════════════════════════════════════════════════════
   core.js — config, API client, login/session, UI helpers,
   navigation and the dashboard page.
   Loaded first; the other js files rely on what is defined here.
════════════════════════════════════════════════════════════ */

const API_BASE_URL = String(
  (window.__ENV__ && window.__ENV__.API_BASE_URL) ||
    "http://localhost:8000/api/v1",
).replace(/\/+$/, "");

const SESSION_KEY = "pw_admin_session";

let session = null; // { token, expiresAt, user }
const state = { categories: [], categoriesLoaded: false, lowStock: 5 };

/* ═══════════════ API CLIENT ═══════════════ */

class ApiError extends Error {
  constructor(message, status = 0, errors = null) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

/** First readable message out of a Laravel / ApiResponse error body. */
function errorMessage(body, fallback) {
  if (body && body.errors && typeof body.errors === "object") {
    const first = Object.values(body.errors).flat()[0];
    if (first) return String(first);
  }
  return (body && body.message) || fallback;
}

/**
 * api("/admin/orders", { query: {page: 2}, method: "PATCH", json: {...}, form: FormData })
 * Returns the whole response body: { success, message, data, meta }.
 */
async function api(path, { method = "GET", query, json, form } = {}) {
  let url = API_BASE_URL + path;

  if (query) {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") params.set(k, v);
    });
    const qs = params.toString();
    if (qs) url += "?" + qs;
  }

  const headers = { Accept: "application/json" };
  if (session && session.token) headers.Authorization = "Bearer " + session.token;

  let body;
  if (json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(json);
  } else if (form) {
    body = form; // the browser sets the multipart boundary itself
  }

  let res;
  try {
    res = await fetch(url, { method, headers, body });
  } catch (e) {
    throw new ApiError(
      "Cannot reach the server. Check your internet or the API address in config.js.",
    );
  }

  let data = {};
  try {
    data = await res.json();
  } catch (e) {
    /* non-JSON body */
  }

  if (res.status === 401 && session) {
    forceLogout("Your session expired. Please sign in again.");
    throw new ApiError("Session expired", 401);
  }

  if (!res.ok || data.success === false) {
    throw new ApiError(
      errorMessage(data, "Something went wrong (" + res.status + ")"),
      res.status,
      data.errors || null,
    );
  }

  return data;
}

/* ═══════════════ SMALL HELPERS ═══════════════ */

/** Escape text before putting it into innerHTML. Use it on EVERY dynamic value. */
function esc(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

const rupeeFmt = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

function inr(n) {
  return "₹" + rupeeFmt.format(Number(n) || 0);
}

function fmtDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d)) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function showToast(msg, type = "info") {
  const icons = {
    success: "fa-circle-check",
    error: "fa-circle-xmark",
    info: "fa-circle-info",
  };
  const box = document.getElementById("toastContainer");
  const toast = document.createElement("div");
  toast.className = "toast " + type;
  toast.innerHTML = `<i class="fas ${icons[type] || icons.info}"></i><p>${esc(msg)}</p>`;
  box.appendChild(toast);
  setTimeout(
    () => {
      toast.style.opacity = "0";
      toast.style.transform = "translateX(20px)";
      toast.style.transition = "all 0.3s";
      setTimeout(() => toast.remove(), 300);
    },
    type === "error" ? 5000 : 3000,
  );
}

function startButtonLoading(btn, text = "Please wait…") {
  if (!btn) return;
  btn.dataset.originalHtml = btn.innerHTML;
  btn.disabled = true;
  btn.classList.add("btn-loading");
  btn.innerHTML = `<span class="btn-spinner"></span>${esc(text)}`;
}

function stopButtonLoading(btn) {
  if (!btn) return;
  btn.disabled = false;
  btn.classList.remove("btn-loading");
  if (btn.dataset.originalHtml) btn.innerHTML = btn.dataset.originalHtml;
}

function openModal(id) {
  document.getElementById(id).classList.add("open");
}

function closeModal(id) {
  document.getElementById(id).classList.remove("open");
}

function debounce(fn, ms = 350) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

function statusBadge(status, label) {
  return `<span class="status-badge ${esc(status)}">${esc(label || status)}</span>`;
}

function thumb(url) {
  return url
    ? `<img class="thumb-img" src="${esc(url)}" alt="" loading="lazy" />`
    : `<div class="thumb-ph"><i class="fas fa-image"></i></div>`;
}

/** Previous / next buttons. onPage(n) is called with the new page number. */
function renderPager(elId, meta, onPage) {
  const el = document.getElementById(elId);
  if (!meta || !meta.total) {
    el.style.display = "none";
    el.innerHTML = "";
    return;
  }
  el.style.display = "flex";
  el.innerHTML = `
    <span>Page ${meta.current_page} of ${meta.last_page} · ${meta.total} result${meta.total === 1 ? "" : "s"}</span>
    <div class="pager-btns">
      <button class="btn btn-secondary btn-sm" data-go="${meta.current_page - 1}" ${meta.current_page <= 1 ? "disabled" : ""}>
        <i class="fas fa-chevron-left"></i> Prev
      </button>
      <button class="btn btn-secondary btn-sm" data-go="${meta.current_page + 1}" ${meta.current_page >= meta.last_page ? "disabled" : ""}>
        Next <i class="fas fa-chevron-right"></i>
      </button>
    </div>`;
  el.onclick = (e) => {
    const btn = e.target.closest("[data-go]");
    if (btn && !btn.disabled) onPage(Number(btn.dataset.go));
  };
}

function tableMessage(cols, text, cls = "empty-row") {
  return `<tr class="${cls}"><td colspan="${cols}">${esc(text)}</td></tr>`;
}

/* Confirm dialog: const ok = await confirmDialog("Delete this?", { danger: true }) */
let confirmResolver = null;

function confirmDialog(
  message,
  { title = "Are you sure?", okText = "Confirm", danger = true } = {},
) {
  document.getElementById("confirmTitle").textContent = title;
  document.getElementById("confirmMessage").textContent = message;
  const ok = document.getElementById("confirmOk");
  ok.textContent = okText;
  ok.className = "btn " + (danger ? "btn-danger" : "btn-primary");
  openModal("confirmModal");
  return new Promise((resolve) => {
    confirmResolver = resolve;
  });
}

function resolveConfirm(result) {
  closeModal("confirmModal");
  if (confirmResolver) confirmResolver(result);
  confirmResolver = null;
}

/* ═══════════════ LOGIN / SESSION ═══════════════ */

function togglePassword() {
  const input = document.getElementById("loginPassword");
  const icon = document.getElementById("eyeIcon");
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  icon.classList.toggle("fa-eye", !show);
  icon.classList.toggle("fa-eye-slash", show);
}

function saveSession() {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch (e) {
    /* private mode — session just lasts until the tab closes */
  }
}

function clearSession() {
  session = null;
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch (e) {
    /* ignore */
  }
}

function isAdmin() {
  return !!session && session.user && session.user.role === "admin";
}

async function doLogin(event) {
  if (event) event.preventDefault();
  const btn = document.getElementById("loginBtn");
  const email = document.getElementById("loginEmail").value.trim();
  const password = document.getElementById("loginPassword").value;

  if (!email || !password) {
    showToast("Please enter email and password", "error");
    return;
  }

  startButtonLoading(btn, "Signing in…");
  try {
    const res = await api("/admin/auth/login", {
      method: "POST",
      json: { email, password },
    });
    session = {
      token: res.data.token,
      expiresAt: Date.now() + (res.data.expires_in || 43200) * 1000,
      user: res.data.user,
    };
    saveSession();
    document.getElementById("loginPassword").value = "";
    enterApp();
  } catch (e) {
    showToast(e.message, "error");
  } finally {
    stopButtonLoading(btn);
  }
}

function enterApp() {
  document.getElementById("loginScreen").style.display = "none";
  const shell = document.getElementById("appShell");
  shell.style.display = "flex";
  shell.classList.add("visible");

  const u = session.user;
  document.body.classList.toggle("is-staff", u.role !== "admin");
  document.getElementById("sidebarName").textContent = u.name || "Admin";
  document.getElementById("sidebarEmail").textContent = u.email || "";
  document.getElementById("sidebarAvatar").textContent =
    (u.name || u.email || "A")
      .split(/\s+/)
      .map((p) => p[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
  const badge = document.getElementById("sidebarBadge");
  badge.textContent = u.role === "admin" ? "Admin" : "Staff";
  badge.className = "role-badge " + (u.role === "admin" ? "super" : "admin");

  showPage("dashboard", document.querySelector('[data-page="dashboard"]'));
  refreshPendingBadge();
}

function showLogin() {
  document.getElementById("appShell").style.display = "none";
  document.getElementById("appShell").classList.remove("visible");
  document.getElementById("loginScreen").style.display = "flex";
}

function forceLogout(message) {
  clearSession();
  showLogin();
  if (message) showToast(message, "info");
}

async function doLogout() {
  try {
    await api("/admin/auth/logout", { method: "POST" });
  } catch (e) {
    /* token may already be dead — either way we leave */
  }
  clearSession();
  showLogin();
}

/** Called once when the page opens: resume a saved session if it is still valid. */
async function boot() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
  } catch (e) {
    /* ignore */
  }

  if (!saved || !saved.token || saved.expiresAt < Date.now()) {
    clearSession();
    showLogin();
    return;
  }

  session = saved;
  try {
    const res = await api("/admin/me"); // also proves the token still works
    session.user = res.data;
    saveSession();
    enterApp();
  } catch (e) {
    if (session) forceLogout();
  }
}

/* ═══════════════ NAVIGATION ═══════════════ */

const PAGE_TITLES = {
  dashboard: "Dashboard",
  orders: "Orders",
  categories: "Categories",
  products: "Items",
};

let currentPage = "dashboard";

function showPage(name, navEl) {
  currentPage = name;
  document.body.classList.remove("nav-open");
  document.querySelectorAll(".page").forEach((p) => p.classList.remove("active"));
  document.querySelectorAll(".nav-item").forEach((n) => n.classList.remove("active"));

  const page = document.getElementById("page-" + name);
  if (page) {
    page.classList.add("active");
    page.classList.remove("animate-in");
    void page.offsetWidth;
    page.classList.add("animate-in");
  }
  if (navEl) navEl.classList.add("active");
  document.getElementById("topbarTitle").textContent = PAGE_TITLES[name] || name;

  if (name === "dashboard") loadDashboard();
  if (name === "orders") loadOrders();
  if (name === "categories") loadCategories();
  if (name === "products") initProductsPage();
}

function refreshCurrentPage() {
  showPage(currentPage, document.querySelector(`[data-page="${currentPage}"]`));
  refreshPendingBadge();
}

/** Orange number next to "Orders" = orders waiting to be confirmed. */
async function refreshPendingBadge() {
  try {
    const res = await api("/admin/orders", { query: { status: "pending", per_page: 1 } });
    const n = (res.meta && res.meta.total) || 0;
    const badge = document.getElementById("ordersNavBadge");
    badge.textContent = n;
    badge.style.display = n > 0 ? "inline-block" : "none";
  } catch (e) {
    /* badge is a nicety — ignore failures */
  }
}

/* ═══════════════ DASHBOARD ═══════════════ */

async function loadDashboard() {
  try {
    const [dash, recent] = await Promise.all([
      api("/admin/dashboard"),
      api("/admin/orders", { query: { per_page: 6 } }),
    ]);
    renderDashboard(dash.data);
    renderRecentOrders(recent.data);
  } catch (e) {
    showToast(e.message, "error");
  }
}

function renderDashboard(d) {
  document.getElementById("dRevToday").textContent = inr(d.sales.today.revenue);
  document.getElementById("dOrdersToday").textContent = d.sales.today.orders;
  document.getElementById("dPending").textContent = d.pending_orders;
  document.getElementById("dUnpaid").textContent = d.unpaid_orders;

  const row = (label, s) => `
    <div class="report-row">
      <span class="report-label">${label}</span>
      <span style="text-align:right">
        <span class="report-value">${inr(s.revenue)}</span>
        <div class="sub-text">${s.orders} order${s.orders === 1 ? "" : "s"}</div>
      </span>
    </div>`;
  document.getElementById("dSales").innerHTML =
    row("Today", d.sales.today) +
    row("Last 7 days", d.sales.last_7_days) +
    row("Last 30 days", d.sales.last_30_days);

  const top = d.top_products_30d || [];
  document.getElementById("dTop").innerHTML = top.length
    ? top
        .map(
          (p) => `
      <div class="report-row">
        <span class="report-label" style="min-width:0">
          <div style="color:var(--text);font-size:13px">${esc(p.title)}</div>
          <div class="sub-text">${esc(p.sku)} · ${inr(p.revenue)}</div>
        </span>
        <span class="report-value nowrap">${p.units} sold</span>
      </div>`,
        )
        .join("")
    : `<div class="muted" style="font-size:13px">No sales in the last 30 days yet.</div>`;

  if (d.low_stock && d.low_stock.threshold !== undefined) state.lowStock = d.low_stock.threshold;
  const low = (d.low_stock && d.low_stock.products) || [];
  document.getElementById("dLowSub").textContent =
    "At or below " + ((d.low_stock && d.low_stock.threshold) ?? 5) + " units";
  document.getElementById("dLow").innerHTML = low.length
    ? low
        .map(
          (p) => `
      <div class="report-row">
        <span class="report-label" style="min-width:0">
          <div style="color:var(--text);font-size:13px">${esc(p.title)}</div>
          <div class="sub-text">${esc(p.sku)}</div>
        </span>
        <span class="stock-pill ${p.stock_qty <= 0 ? "critical" : "low"}">${p.stock_qty <= 0 ? "Out" : p.stock_qty + " left"}</span>
      </div>`,
        )
        .join("")
    : `<div class="muted" style="font-size:13px">All items are well stocked.</div>`;
}

function renderRecentOrders(orders) {
  const body = document.getElementById("dRecent");
  if (!orders.length) {
    body.innerHTML = tableMessage(6, "No orders yet.");
    return;
  }
  body.innerHTML = orders
    .map(
      (o) => `
    <tr style="cursor:pointer" onclick="openOrder('${esc(o.order_number)}')">
      <td><span class="order-id">${esc(o.order_number)}</span></td>
      <td>${esc(o.customer.name)}</td>
      <td>${inr(o.totals.total)}</td>
      <td>${statusBadge(o.payment_status)}</td>
      <td>${statusBadge(o.status, o.status_label)}</td>
      <td class="muted">${fmtDate(o.placed_at)}</td>
    </tr>`,
    )
    .join("");
}

/* ═══════════════ START ═══════════════ */

document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll(".modal-overlay").forEach((overlay) => {
    overlay.addEventListener("mousedown", (e) => {
      if (e.target !== overlay) return;
      if (overlay.id === "confirmModal") resolveConfirm(false);
      else overlay.classList.remove("open");
    });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (document.getElementById("confirmModal").classList.contains("open")) {
      resolveConfirm(false);
      return;
    }
    document.querySelectorAll(".modal-overlay.open").forEach((m) => m.classList.remove("open"));
  });
  boot();
});