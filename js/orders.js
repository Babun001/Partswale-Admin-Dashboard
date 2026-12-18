/* ════════════════════════════════════════════════════════════
   orders.js — order list, filters, order details and updates
════════════════════════════════════════════════════════════ */

const ORDER_TABS = [
  { key: "", label: "All" },
  { key: "pending", label: "Pending" },
  { key: "confirmed", label: "Confirmed" },
  { key: "packed", label: "Packed" },
  { key: "shipped", label: "Shipped" },
  { key: "delivered", label: "Delivered" },
  { key: "cancelled", label: "Cancelled" },
];

/* What the "next step" button does for each status (matches the backend's allowed moves). */
const ORDER_NEXT = {
  pending: { to: "confirmed", label: "Confirm order", icon: "fa-check" },
  confirmed: { to: "packed", label: "Mark as packed", icon: "fa-box" },
  packed: { to: "shipped", label: "Mark as shipped", icon: "fa-truck" },
  shipped: { to: "delivered", label: "Mark as delivered", icon: "fa-circle-check" },
};

const ordersState = { status: "", payment: "", q: "", from: "", to: "", page: 1, counts: null };
let ordersRequestId = 0;
let openOrderNumber = null;

/* ═══════════════ LIST ═══════════════ */

async function loadOrders() {
  const body = document.getElementById("ordersBody");
  const requestId = ++ordersRequestId; // ignore answers that arrive late
  body.innerHTML = tableMessage(8, "Loading orders…", "loading-row");

  try {
    const res = await api("/admin/orders", {
      query: {
        status: ordersState.status,
        payment_status: ordersState.payment,
        q: ordersState.q,
        from: ordersState.from,
        to: ordersState.to,
        page: ordersState.page,
        per_page: 20,
      },
    });
    if (requestId !== ordersRequestId) return;

    ordersState.counts = (res.meta && res.meta.status_counts) || null;
    renderOrderTabs();
    renderOrderRows(res.data);
    renderPager("ordersPager", res.meta, (p) => {
      ordersState.page = p;
      loadOrders();
    });
  } catch (e) {
    if (requestId !== ordersRequestId) return;
    body.innerHTML = tableMessage(8, e.message);
  }
}

function renderOrderTabs() {
  const counts = ordersState.counts || {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  document.getElementById("orderTabs").innerHTML = ORDER_TABS.map((t) => {
    const n = t.key === "" ? total : counts[t.key] || 0;
    return `<button class="tab-btn ${ordersState.status === t.key ? "active" : ""}" onclick="setOrderFilter('status','${t.key}')">
      ${t.label}<span class="count">${n}</span></button>`;
  }).join("");
}

function renderOrderRows(orders) {
  const body = document.getElementById("ordersBody");
  if (!orders.length) {
    body.innerHTML = tableMessage(8, "No orders match these filters.");
    return;
  }
  body.innerHTML = orders
    .map(
      (o) => `
    <tr>
      <td><span class="order-id">${esc(o.order_number)}</span></td>
      <td class="muted nowrap">${fmtDate(o.placed_at)}</td>
      <td>
        <div>${esc(o.customer.name)}</div>
        <div class="sub-text">${esc(o.customer.phone)}</div>
      </td>
      <td>${o.items_count}</td>
      <td><span class="price-text">${inr(o.totals.total)}</span></td>
      <td>
        <div class="sub-text" style="margin:0 0 4px">${esc(o.payment_method_label)}</div>
        ${statusBadge(o.payment_status)}
      </td>
      <td>${statusBadge(o.status, o.status_label)}</td>
      <td class="text-right">
        <button class="btn btn-secondary btn-sm" onclick="openOrder('${esc(o.order_number)}')">
          <i class="fas fa-eye"></i> View
        </button>
      </td>
    </tr>`,
    )
    .join("");
}

function setOrderFilter(key, value) {
  ordersState[key] = value;
  ordersState.page = 1;
  loadOrders();
}

const onOrderSearch = debounce((value) => setOrderFilter("q", value.trim()));

function clearOrderFilters() {
  Object.assign(ordersState, { status: "", payment: "", q: "", from: "", to: "", page: 1 });
  document.getElementById("orderSearch").value = "";
  document.getElementById("orderPayment").value = "";
  document.getElementById("orderFrom").value = "";
  document.getElementById("orderTo").value = "";
  loadOrders();
}

/* ═══════════════ DETAIL ═══════════════ */

async function openOrder(number) {
  openOrderNumber = number;
  document.getElementById("orderModalTitle").textContent = "Order " + number;
  document.getElementById("orderModalBody").innerHTML =
    `<div class="muted" style="padding:40px;text-align:center">Loading…</div>`;
  openModal("orderModal");

  try {
    const res = await api("/admin/orders/" + encodeURIComponent(number));
    renderOrderDetail(res.data);
  } catch (e) {
    closeModal("orderModal");
    showToast(e.message, "error");
  }
}

function renderOrderDetail(o) {
  const a = o.shipping_address || {};
  const addressLines = [
    a.address1,
    a.address2,
    [a.city, a.state].filter(Boolean).join(", "),
    [a.postal_code, a.country].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .map(esc)
    .join("<br>");

  const phone = o.customer.phone
    ? `<a href="tel:${esc(o.customer.phone)}">${esc(o.customer.phone)}</a>`
    : "—";
  const email = o.customer.email
    ? `<a href="mailto:${esc(o.customer.email)}">${esc(o.customer.email)}</a>`
    : "—";

  const t = o.tracking || {};
  const trackingHtml = t.courier_name
    ? `<p><strong>${esc(t.courier_name)}</strong><br>${t.tracking_number ? "Tracking: " + esc(t.tracking_number) + "<br>" : ""}
       <span class="muted">Shipped ${fmtDate(t.shipped_at)}</span>${t.delivered_at ? `<br><span class="muted">Delivered ${fmtDate(t.delivered_at)}</span>` : ""}</p>`
    : `<p class="muted">Not shipped yet</p>`;

  const items = (o.items || [])
    .map(
      (i) => `
    <tr>
      <td><div class="cell-flex">${thumb(i.image)}
        <div><div>${esc(i.title)}</div><div class="sub-text">${esc(i.sku)}</div></div></div></td>
      <td>${i.quantity}</td>
      <td>${inr(i.unit_price)}${i.compare_at_price ? `<div class="sub-text" style="text-decoration:line-through">${inr(i.compare_at_price)}</div>` : ""}</td>
      <td class="text-right"><strong>${inr(i.line_total)}</strong></td>
    </tr>`,
    )
    .join("");

  const timeline = (o.timeline || [])
    .map(
      (e) => `<li><strong>${esc(e.label)}</strong>${e.note ? ` — ${esc(e.note)}` : ""}
        <div class="when">${fmtDate(e.at)}</div></li>`,
    )
    .join("");

  document.getElementById("orderModalTitle").textContent = "Order " + o.order_number;
  document.getElementById("orderModalBody").innerHTML = `
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:18px">
      ${statusBadge(o.status, o.status_label)}
      ${statusBadge(o.payment_status, "Payment " + o.payment_status)}
      <span class="muted" style="font-size:12px">Placed ${fmtDate(o.placed_at)}</span>
    </div>

    <div class="detail-grid">
      <div class="detail-box"><h4>Customer</h4>
        <p><strong>${esc(o.customer.name)}</strong><br>${phone}<br>${email}</p></div>
      <div class="detail-box"><h4>Delivery address</h4><p>${addressLines || "—"}</p></div>
      <div class="detail-box"><h4>Payment</h4>
        <p>${esc(o.payment_method_label)}<br><span class="muted">Status: ${esc(o.payment_status)}</span></p></div>
      <div class="detail-box"><h4>Courier</h4>${trackingHtml}</div>
    </div>

    ${o.note ? `<div class="detail-box" style="margin-bottom:20px"><h4>Customer note</h4><p>${esc(o.note)}</p></div>` : ""}

    <div class="section-title">Items</div>
    <div class="table-scroll">
      <table class="data-table">
        <thead><tr><th>Item</th><th>Qty</th><th>Price</th><th class="text-right">Total</th></tr></thead>
        <tbody>${items}</tbody>
      </table>
    </div>
    <div class="totals-box">
      <div class="report-row"><span class="report-label">Subtotal</span><span>${inr(o.totals.subtotal)}</span></div>
      <div class="report-row"><span class="report-label">Shipping</span><span>${esc(o.totals.shipping_label)}</span></div>
      <div class="report-row"><span class="report-label"><strong>Total</strong></span><span class="report-value">${inr(o.totals.total)}</span></div>
    </div>

    <div class="section-title" style="margin-top:22px">Order timeline</div>
    <ul class="timeline">${timeline || `<li class="muted">No events yet</li>`}</ul>

    ${renderOrderActions(o)}
  `;
}

function renderOrderActions(o) {
  const next = ORDER_NEXT[o.status];
  const num = esc(o.order_number);
  let statusPanel = "";

  if (next || o.can_cancel) {
    const shipFields =
      next && next.to === "shipped"
        ? `<div class="form-row">
            <div class="form-group"><label>Courier name *</label>
              <input type="text" id="oaCourier" maxlength="100" placeholder="e.g. Delhivery, DTDC" /></div>
            <div class="form-group"><label>Tracking number</label>
              <input type="text" id="oaTracking" maxlength="100" placeholder="Optional" /></div>
          </div>`
        : "";
    statusPanel = `
      <div class="section-title">Update order</div>
      <div class="action-panel">
        ${shipFields}
        <div class="form-group"><label>Note (optional)</label>
          <input type="text" id="oaNote" maxlength="255" placeholder="Shown in the order timeline" /></div>
        ${next && next.to === "delivered" && o.payment_method === "cod" ? `<div class="field-hint" style="margin:-4px 0 12px">Cash on Delivery orders are marked as paid when delivered.</div>` : ""}
        <div class="action-row">
          ${next ? `<button class="btn btn-primary" id="oaNextBtn" onclick="advanceOrder('${num}','${next.to}')"><i class="fas ${next.icon}"></i> ${next.label}</button>` : ""}
          ${o.can_cancel ? `<button class="btn btn-danger" onclick="cancelOrderAction('${num}')"><i class="fas fa-ban"></i> Cancel order</button>` : ""}
        </div>
      </div>`;
  }

  const paymentPanel = `
    <div class="section-title" style="margin-top:22px">Payment status</div>
    <div class="action-panel">
      <div class="action-row">
        <div class="form-group" style="margin:0;flex:1;min-width:150px"><label>Status</label>
          <select id="opStatus">
            ${["pending", "paid", "failed", "refunded"]
              .map((s) => `<option value="${s}" ${o.payment_status === s ? "selected" : ""}>${s[0].toUpperCase() + s.slice(1)}</option>`)
              .join("")}
          </select></div>
        <div class="form-group" style="margin:0;flex:2;min-width:180px"><label>Note (optional)</label>
          <input type="text" id="opNote" maxlength="255" placeholder="e.g. UPI ref 4821…" /></div>
        <button class="btn btn-secondary" id="opSaveBtn" onclick="savePaymentAction('${num}')">Save payment</button>
      </div>
    </div>`;

  return statusPanel + paymentPanel;
}

/** After any change the server sends back the fresh order — show it and refresh the list. */
function afterOrderChange(order, message) {
  renderOrderDetail(order);
  showToast(message, "success");
  loadOrders();
  refreshPendingBadge();
  if (currentPage === "dashboard") loadDashboard();
}

async function advanceOrder(number, to) {
  const note = (document.getElementById("oaNote") || {}).value || "";
  const json = { status: to };
  if (note.trim()) json.note = note.trim();

  if (to === "shipped") {
    const courier = (document.getElementById("oaCourier").value || "").trim();
    if (!courier) {
      showToast("Enter the courier name before marking as shipped.", "error");
      return;
    }
    json.courier_name = courier;
    const tracking = (document.getElementById("oaTracking").value || "").trim();
    if (tracking) json.tracking_number = tracking;
  }

  const btn = document.getElementById("oaNextBtn");
  startButtonLoading(btn, "Updating…");
  try {
    const res = await api(`/admin/orders/${encodeURIComponent(number)}/status`, {
      method: "PATCH",
      json,
    });
    afterOrderChange(res.data, "Order updated.");
  } catch (e) {
    showToast(e.message, "error");
    stopButtonLoading(btn);
  }
}

async function cancelOrderAction(number) {
  const ok = await confirmDialog(
    `Cancel order ${number}? Stock for its items will be put back. This cannot be undone.`,
    { title: "Cancel order", okText: "Yes, cancel order" },
  );
  if (!ok) return;

  const note = ((document.getElementById("oaNote") || {}).value || "").trim();
  try {
    const res = await api(`/admin/orders/${encodeURIComponent(number)}/status`, {
      method: "PATCH",
      json: { status: "cancelled", ...(note ? { note } : {}) },
    });
    afterOrderChange(res.data, "Order cancelled.");
  } catch (e) {
    showToast(e.message, "error");
  }
}

async function savePaymentAction(number) {
  const json = { payment_status: document.getElementById("opStatus").value };
  const note = document.getElementById("opNote").value.trim();
  if (note) json.note = note;

  const btn = document.getElementById("opSaveBtn");
  startButtonLoading(btn, "Saving…");
  try {
    const res = await api(`/admin/orders/${encodeURIComponent(number)}/payment`, {
      method: "PATCH",
      json,
    });
    afterOrderChange(res.data, "Payment status saved.");
  } catch (e) {
    showToast(e.message, "error");
    stopButtonLoading(btn);
  }
}