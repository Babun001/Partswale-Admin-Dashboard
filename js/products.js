/* ════════════════════════════════════════════════════════════
   products.js — "Items": list, filters, add/edit, images, stock,
   delete / restore
════════════════════════════════════════════════════════════ */

const productsState = { q: "", category_id: "", status: "", stock: "", page: 1 };
const prodState = { id: null, images: [], pending: [] };
let productsRequestId = 0;
let productsCache = new Map();
let stockEditId = null;

const MAX_IMAGES = 10;
const MAX_IMAGES_PER_UPLOAD = 8;

/* ═══════════════ LIST ═══════════════ */

async function initProductsPage() {
  try {
    await ensureCategories();
    document.getElementById("productCategory").innerHTML = categoryOptionsHtml(
      productsState.category_id,
      { firstLabel: "All categories", usePath: true },
    );
  } catch (e) {
    showToast(e.message, "error");
  }
  loadProducts();
}

async function loadProducts() {
  const body = document.getElementById("productsBody");
  const requestId = ++productsRequestId;
  body.innerHTML = tableMessage(6, "Loading items…", "loading-row");

  try {
    const res = await api("/admin/products", {
      query: { ...productsState, per_page: 20 },
    });
    if (requestId !== productsRequestId) return;

    productsCache = new Map(res.data.map((p) => [p.id, p]));
    renderProductRows(res.data);
    renderPager("productsPager", res.meta, (p) => {
      productsState.page = p;
      loadProducts();
    });
  } catch (e) {
    if (requestId !== productsRequestId) return;
    body.innerHTML = tableMessage(6, e.message);
  }
}

function stockPill(qty) {
  if (qty <= 0) return `<span class="stock-pill critical">Out of stock</span>`;
  if (qty <= state.lowStock) return `<span class="stock-pill low">${qty} left</span>`;
  return `<span class="stock-pill ok">${qty} in stock</span>`;
}

function renderProductRows(products) {
  const body = document.getElementById("productsBody");
  if (!products.length) {
    body.innerHTML = tableMessage(6, "No items found. Try changing the filters, or add a new item.");
    return;
  }

  body.innerHTML = products
    .map((p) => {
      const trashed = !!p.deleted_at;
      const badge = trashed
        ? statusBadge("trashed", "Deleted")
        : p.is_active
          ? statusBadge("active", "Visible")
          : statusBadge("inactive", "Hidden");

      const actions = trashed
        ? `<button class="btn btn-secondary btn-sm admin-only" onclick="restoreProduct(${p.id})"><i class="fas fa-rotate-left"></i> Restore</button>`
        : `<button class="btn btn-secondary btn-sm" title="Update stock" onclick="openStockModal(${p.id})"><i class="fas fa-boxes-stacked"></i></button>
           <button class="btn btn-secondary btn-sm admin-only" title="Edit" onclick="openProductModal(${p.id})"><i class="fas fa-pen"></i></button>
           <button class="btn btn-danger btn-sm admin-only" title="Delete" onclick="deleteProduct(${p.id})"><i class="fas fa-trash"></i></button>`;

      return `
      <tr>
        <td>
          <div class="cell-flex">
            ${thumb(p.image)}
            <div style="min-width:0">
              <div style="max-width:320px">${esc(p.title)}</div>
              <div class="sub-text">${esc(p.sku)}${p.is_bestseller ? " · ★ Best seller" : ""}</div>
            </div>
          </div>
        </td>
        <td>${p.category ? esc(categoryPath(p.category.id) || p.category.name) : "—"}</td>
        <td>
          <span class="price-text">${inr(p.price)}</span>
          ${p.compare_at_price ? `<div class="sub-text" style="text-decoration:line-through">${inr(p.compare_at_price)}</div>` : ""}
        </td>
        <td>${stockPill(p.stock_qty)}</td>
        <td>${badge}</td>
        <td><div class="actions-cell">${actions}</div></td>
      </tr>`;
    })
    .join("");
}

function setProductFilter(key, value) {
  productsState[key] = value;
  productsState.page = 1;
  loadProducts();
}

const onProductSearch = debounce((value) => setProductFilter("q", value.trim()));

/* ═══════════════ ADD / EDIT ═══════════════ */

function parseTags(tags) {
  if (Array.isArray(tags)) return tags;
  if (typeof tags === "string" && tags) {
    try {
      const parsed = JSON.parse(tags);
      if (Array.isArray(parsed)) return parsed;
    } catch (e) {
      return tags.split(",").map((t) => t.trim()).filter(Boolean);
    }
  }
  return [];
}

async function openProductModal(id = null) {
  try {
    await ensureCategories();
  } catch (e) {
    return showToast(e.message, "error");
  }

  releasePendingPreviews();
  Object.assign(prodState, { id, images: [], pending: [] });
  document.getElementById("pImageFiles").value = "";

  let p = null;
  if (id) {
    try {
      p = (await api("/admin/products/" + id)).data;
    } catch (e) {
      return showToast(e.message, "error");
    }
    prodState.images = p.images || [];
  }

  document.getElementById("productModalTitle").textContent = p ? "Edit Item" : "Add Item";
  document.getElementById("pTitle").value = p ? p.title : "";
  document.getElementById("pSku").value = p ? p.sku : "";
  document.getElementById("pCategory").innerHTML = categoryOptionsHtml(p && p.category ? p.category.id : "", {
    firstLabel: "Select category…",
    usePath: true,
  });
  document.getElementById("pPrice").value = p ? p.price : "";
  document.getElementById("pCompare").value = p && p.compare_at_price ? p.compare_at_price : "";
  document.getElementById("pStock").value = p ? p.stock_qty : 0;
  document.getElementById("pVendor").value = p ? p.vendor || "" : "";
  document.getElementById("pTags").value = p ? parseTags(p.tags).join(", ") : "";
  document.getElementById("pDescription").value = p ? p.description || "" : "";
  document.getElementById("pActive").checked = p ? p.is_active : true;
  document.getElementById("pBest").checked = p ? p.is_bestseller : false;

  renderProductImages();
  openModal("productModal");
  setTimeout(() => document.getElementById("pTitle").focus(), 120);
}

function releasePendingPreviews() {
  prodState.pending.forEach((x) => URL.revokeObjectURL(x.url));
  prodState.pending = [];
}

/* ── images ── */

function renderProductImages() {
  const box = document.getElementById("pImages");

  if (prodState.id) {
    box.innerHTML = prodState.images.length
      ? prodState.images
          .map(
            (img) => `
        <div class="img-tile ${img.is_primary ? "primary" : ""}">
          ${img.is_primary ? `<span class="badge-primary">Main</span>` : ""}
          <img src="${esc(img.url)}" alt="${esc(img.alt || "")}" />
          <div class="img-actions">
            ${img.is_primary ? "<span></span>" : `<button class="img-mini" title="Make main image" onclick="makePrimaryImage(${img.id})"><i class="fas fa-star"></i></button>`}
            <button class="img-mini del" title="Delete image" onclick="deleteProductImage(${img.id})"><i class="fas fa-trash"></i></button>
          </div>
        </div>`,
          )
          .join("")
      : `<div class="field-hint" style="grid-column:1/-1">No images yet.</div>`;
    return;
  }

  box.innerHTML = prodState.pending.length
    ? prodState.pending
        .map(
          (x, i) => `
        <div class="img-tile ${i === 0 ? "primary" : ""}">
          ${i === 0 ? `<span class="badge-primary">Main</span>` : ""}
          <img src="${x.url}" alt="" />
          <div class="img-actions"><span></span>
            <button class="img-mini del" title="Remove" onclick="removePendingImage(${i})"><i class="fas fa-xmark"></i></button>
          </div>
        </div>`,
        )
        .join("")
    : `<div class="field-hint" style="grid-column:1/-1">Images are uploaded when you save the item.</div>`;
}

async function onProductImagesPicked(input) {
  const files = Array.from(input.files || []);
  input.value = "";
  if (!files.length) return;

  if (files.length > MAX_IMAGES_PER_UPLOAD) {
    return showToast(`Pick at most ${MAX_IMAGES_PER_UPLOAD} images at a time.`, "error");
  }
  for (const f of files) {
    const problem = imageProblem(f);
    if (problem) return showToast(problem, "error");
  }

  const existing = prodState.id ? prodState.images.length : prodState.pending.length;
  if (existing + files.length > MAX_IMAGES) {
    return showToast(`An item can have at most ${MAX_IMAGES} images.`, "error");
  }

  // New item: keep them until the item is saved.
  if (!prodState.id) {
    files.forEach((file) => prodState.pending.push({ file, url: URL.createObjectURL(file) }));
    return renderProductImages();
  }

  // Existing item: upload straight away.
  try {
    prodState.images = await uploadProductImages(prodState.id, files);
    renderProductImages();
    showToast(`${files.length} image${files.length === 1 ? "" : "s"} uploaded.`, "success");
    loadProducts();
  } catch (e) {
    showToast(e.message, "error");
  }
}

async function uploadProductImages(productId, files) {
  const form = new FormData();
  files.forEach((f) => form.append("images[]", f));
  const res = await api(`/admin/products/${productId}/images`, { method: "POST", form });
  return res.data;
}

function removePendingImage(index) {
  const [gone] = prodState.pending.splice(index, 1);
  if (gone) URL.revokeObjectURL(gone.url);
  renderProductImages();
}

async function makePrimaryImage(imageId) {
  try {
    const res = await api(`/admin/products/${prodState.id}/images/${imageId}`, {
      method: "PATCH",
      json: { is_primary: true },
    });
    prodState.images = res.data;
    renderProductImages();
    loadProducts();
  } catch (e) {
    showToast(e.message, "error");
  }
}

async function deleteProductImage(imageId) {
  const ok = await confirmDialog("Delete this image?", { title: "Delete image", okText: "Delete" });
  if (!ok) return;
  try {
    const res = await api(`/admin/products/${prodState.id}/images/${imageId}`, { method: "DELETE" });
    prodState.images = res.data;
    renderProductImages();
    loadProducts();
  } catch (e) {
    showToast(e.message, "error");
  }
}

/* ── save ── */

function money(value) {
  return Math.round(Number(value) * 100) / 100;
}

async function saveProduct() {
  const title = document.getElementById("pTitle").value.trim();
  const sku = document.getElementById("pSku").value.trim();
  const categoryId = document.getElementById("pCategory").value;
  const priceRaw = document.getElementById("pPrice").value;
  const compareRaw = document.getElementById("pCompare").value;
  const stockRaw = document.getElementById("pStock").value;

  if (!title) return showToast("Enter the item title.", "error");
  if (!sku) return showToast("Enter a SKU (a unique code for this item).", "error");
  if (!categoryId) return showToast("Choose a category.", "error");
  if (priceRaw === "" || Number(priceRaw) < 0) return showToast("Enter a valid price.", "error");
  if (compareRaw !== "" && money(compareRaw) <= money(priceRaw)) {
    return showToast("The compare-at price must be higher than the selling price.", "error");
  }
  if (stockRaw !== "" && (!Number.isInteger(Number(stockRaw)) || Number(stockRaw) < 0)) {
    return showToast("Stock must be a whole number, 0 or more.", "error");
  }

  const payload = {
    title,
    sku,
    category_id: Number(categoryId),
    price: money(priceRaw),
    compare_at_price: compareRaw === "" ? null : money(compareRaw),
    stock_qty: stockRaw === "" ? 0 : parseInt(stockRaw, 10),
    vendor: document.getElementById("pVendor").value.trim() || null,
    description: document.getElementById("pDescription").value.trim() || null,
    tags: document.getElementById("pTags").value.split(",").map((t) => t.trim()).filter(Boolean),
    is_active: document.getElementById("pActive").checked,
    is_bestseller: document.getElementById("pBest").checked,
  };

  const btn = document.getElementById("pSaveBtn");
  startButtonLoading(btn, "Saving…");
  try {
    const editing = !!prodState.id;
    const res = await api(editing ? "/admin/products/" + prodState.id : "/admin/products", {
      method: editing ? "PATCH" : "POST",
      json: payload,
    });

    if (!editing && prodState.pending.length) {
      try {
        await uploadProductImages(res.data.id, prodState.pending.map((x) => x.file));
      } catch (imgErr) {
        showToast("Item saved, but the images failed: " + imgErr.message + " — open the item to add them again.", "error");
      }
    }

    releasePendingPreviews();
    closeModal("productModal");
    showToast(editing ? "Item updated." : "Item added.", "success");
    loadProducts();
  } catch (e) {
    showToast(e.message, "error");
  } finally {
    stopButtonLoading(btn);
  }
}

/* ═══════════════ STOCK ═══════════════ */

function openStockModal(id) {
  const p = productsCache.get(id);
  if (!p) return;
  stockEditId = id;
  document.getElementById("stockModalItem").innerHTML =
    `<strong style="color:var(--text)">${esc(p.title)}</strong><br>Current stock: ${p.stock_qty}`;
  document.getElementById("stockMode").value = "set";
  document.getElementById("stockValue").value = p.stock_qty;
  openModal("stockModal");
  setTimeout(() => document.getElementById("stockValue").select(), 120);
}

async function saveStock() {
  const mode = document.getElementById("stockMode").value;
  const raw = document.getElementById("stockValue").value;
  if (raw === "" || !Number.isInteger(Number(raw))) {
    return showToast("Enter a whole number.", "error");
  }

  const btn = document.getElementById("stockSaveBtn");
  startButtonLoading(btn, "Updating…");
  try {
    await api(`/admin/products/${stockEditId}/stock`, {
      method: "PATCH",
      json: { [mode]: parseInt(raw, 10) },
    });
    closeModal("stockModal");
    showToast("Stock updated.", "success");
    loadProducts();
  } catch (e) {
    showToast(e.message, "error");
  } finally {
    stopButtonLoading(btn);
  }
}

/* ═══════════════ DELETE / RESTORE ═══════════════ */

async function deleteProduct(id) {
  const p = productsCache.get(id);
  const ok = await confirmDialog(
    `Delete “${p ? p.title : "this item"}”? It disappears from the store, but old orders keep their details. You can bring it back from the “Deleted” filter.`,
    { title: "Delete item", okText: "Delete" },
  );
  if (!ok) return;
  try {
    await api("/admin/products/" + id, { method: "DELETE" });
    showToast("Item deleted.", "success");
    loadProducts();
  } catch (e) {
    showToast(e.message, "error");
  }
}

async function restoreProduct(id) {
  try {
    await api(`/admin/products/${id}/restore`, { method: "POST" });
    showToast("Item restored.", "success");
    loadProducts();
  } catch (e) {
    showToast(e.message, "error");
  }
}