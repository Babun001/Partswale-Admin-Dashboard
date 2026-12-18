/* ════════════════════════════════════════════════════════════
   categories.js — categories + sub-categories (tree), add/edit/delete,
   image upload. Also holds the shared category helpers used by Items.
════════════════════════════════════════════════════════════ */

const catState = { id: null, requireParent: false, file: null, removeImage: false, previewUrl: null };

/* ═══════════════ SHARED HELPERS ═══════════════ */

function categoryById(id) {
  return state.categories.find((c) => String(c.id) === String(id));
}

/** "Laptop Parts › Batteries" */
function categoryPath(id) {
  const names = [];
  let c = categoryById(id);
  let guard = 0;
  while (c && guard++ < 10) {
    names.unshift(c.name);
    c = c.parent_id ? categoryById(c.parent_id) : null;
  }
  return names.join(" › ");
}

/** Flat list in tree order: [{ cat, depth }] */
function flattenCategories(excludeId = null) {
  const byParent = new Map();
  state.categories.forEach((c) => {
    const key = c.parent_id || 0;
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(c);
  });

  const out = [];
  const walk = (parentKey, depth) => {
    (byParent.get(parentKey) || []).forEach((c) => {
      if (excludeId && String(c.id) === String(excludeId)) return; // skips its whole branch
      out.push({ cat: c, depth });
      walk(c.id, depth + 1);
    });
  };
  walk(0, 0);
  return out;
}

/** <option> list with the tree shown by indentation. */
function categoryOptionsHtml(selectedId, { excludeId = null, firstLabel = null, usePath = false } = {}) {
  let html = firstLabel !== null ? `<option value="">${esc(firstLabel)}</option>` : "";
  flattenCategories(excludeId).forEach(({ cat, depth }) => {
    const label = usePath ? categoryPath(cat.id) : "\u00A0\u00A0".repeat(depth) + (depth ? "↳ " : "") + cat.name;
    html += `<option value="${cat.id}" ${String(selectedId) === String(cat.id) ? "selected" : ""}>${esc(label)}${cat.is_active ? "" : " (hidden)"}</option>`;
  });
  return html;
}

async function ensureCategories(force = false) {
  if (state.categoriesLoaded && !force) return;
  const res = await api("/admin/categories");
  state.categories = res.data;
  state.categoriesLoaded = true;
}

/* ═══════════════ LIST ═══════════════ */

async function loadCategories() {
  document.getElementById("categoriesBody").innerHTML = tableMessage(5, "Loading categories…", "loading-row");
  try {
    await ensureCategories(true);
    renderCategories();
  } catch (e) {
    document.getElementById("categoriesBody").innerHTML = tableMessage(5, e.message);
  }
}

function categoryRow(c, depth, showPath) {
  const indent = showPath ? 0 : depth * 26;
  return `
  <tr>
    <td>
      <div class="cell-flex" style="padding-left:${indent}px">
        ${depth && !showPath ? `<span class="tree-indent">↳</span>` : ""}
        ${thumb(c.image)}
        <div>
          <div style="font-weight:${depth ? 500 : 700}">${esc(c.name)}</div>
          <div class="sub-text">${showPath ? esc(categoryPath(c.id)) : "/" + esc(c.handle)}</div>
        </div>
      </div>
    </td>
    <td>${c.products_count ?? 0}</td>
    <td>${c.sort_order}</td>
    <td>${c.is_active ? statusBadge("active", "Visible") : statusBadge("inactive", "Hidden")}</td>
    <td class="admin-only">
      <div class="actions-cell">
        <button class="btn btn-secondary btn-sm" title="Add sub-category" onclick="openCategoryModal({ parentId: ${c.id} })"><i class="fas fa-plus"></i></button>
        <button class="btn btn-secondary btn-sm" title="Edit" onclick="openCategoryModal({ id: ${c.id} })"><i class="fas fa-pen"></i></button>
        <button class="btn btn-danger btn-sm" title="Delete" onclick="deleteCategory(${c.id})"><i class="fas fa-trash"></i></button>
      </div>
    </td>
  </tr>`;
}

function renderCategories() {
  const body = document.getElementById("categoriesBody");
  const q = document.getElementById("categorySearch").value.trim().toLowerCase();
  const total = state.categories.length;
  const subs = state.categories.filter((c) => c.parent_id).length;
  document.getElementById("categoryCount").textContent =
    `${total - subs} categories · ${subs} sub-categories`;

  if (!total) {
    body.innerHTML = tableMessage(5, "No categories yet. Click “Add Category” to create the first one.");
    return;
  }

  if (q) {
    const hits = state.categories.filter(
      (c) => c.name.toLowerCase().includes(q) || c.handle.toLowerCase().includes(q),
    );
    body.innerHTML = hits.length
      ? hits.map((c) => categoryRow(c, 0, true)).join("")
      : tableMessage(5, "No category matches your search.");
    return;
  }

  body.innerHTML = flattenCategories()
    .map(({ cat, depth }) => categoryRow(cat, depth, false))
    .join("");
}

/* ═══════════════ ADD / EDIT ═══════════════ */

async function openCategoryModal({ id = null, parentId = null, mode = "cat" } = {}) {
  try {
    await ensureCategories();
  } catch (e) {
    showToast(e.message, "error");
    return;
  }

  const cat = id ? categoryById(id) : null;
  const isSub = mode === "sub" || !!parentId || (cat && cat.parent_id);
  Object.assign(catState, {
    id: cat ? cat.id : null,
    requireParent: !cat && isSub, // new sub-categories must pick a parent
    file: null,
    removeImage: false,
  });
  clearCategoryPreviewUrl();

  document.getElementById("categoryModalTitle").textContent = cat
    ? isSub ? "Edit Sub-category" : "Edit Category"
    : isSub ? "Add Sub-category" : "Add Category";
  document.getElementById("catName").value = cat ? cat.name : "";
  document.getElementById("catSort").value = cat ? cat.sort_order : 0;
  document.getElementById("catActive").checked = cat ? cat.is_active : true;
  document.getElementById("catImageFile").value = "";

  // Parent select. A sub-category must have a parent; a top-level one may not.
  const parentSel = document.getElementById("catParent");
  const selected = cat ? cat.parent_id : parentId;
  parentSel.innerHTML = categoryOptionsHtml(selected, {
    excludeId: cat ? cat.id : null, // can't move a category under itself or its children
    firstLabel: catState.requireParent ? "Select parent category…" : "None — top-level category",
  });
  document.getElementById("catParentLabel").textContent = catState.requireParent
    ? "Parent category *"
    : "Parent category (leave empty for top-level)";

  setCategoryImagePreview(cat ? cat.image : null);
  openModal("categoryModal");
  setTimeout(() => document.getElementById("catName").focus(), 120);
}

function clearCategoryPreviewUrl() {
  if (catState.previewUrl) URL.revokeObjectURL(catState.previewUrl);
  catState.previewUrl = null;
}

function setCategoryImagePreview(url) {
  const img = document.getElementById("catImagePreview");
  img.style.display = url ? "block" : "none";
  if (url) img.src = url;
  document.getElementById("catImageRemove").style.display = url ? "inline-flex" : "none";
}

function onCategoryImagePicked(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const problem = imageProblem(file);
  if (problem) {
    showToast(problem, "error");
    input.value = "";
    return;
  }
  clearCategoryPreviewUrl();
  catState.file = file;
  catState.removeImage = false;
  catState.previewUrl = URL.createObjectURL(file);
  setCategoryImagePreview(catState.previewUrl);
}

function removeCategoryImage() {
  clearCategoryPreviewUrl();
  catState.file = null;
  catState.removeImage = true;
  document.getElementById("catImageFile").value = "";
  setCategoryImagePreview(null);
}

/** Shared by category + product uploads. Returns an error text, or "" when fine. */
function imageProblem(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    return `“${file.name}” is not a JPG, PNG or WebP image.`;
  }
  if (file.size > 4 * 1024 * 1024) {
    return `“${file.name}” is bigger than 4 MB.`;
  }
  return "";
}

async function saveCategory() {
  const name = document.getElementById("catName").value.trim();
  const parentRaw = document.getElementById("catParent").value;
  const sortRaw = document.getElementById("catSort").value;

  if (!name) return showToast("Enter a category name.", "error");
  if (catState.requireParent && !parentRaw) return showToast("Choose the parent category.", "error");

  const payload = {
    name,
    parent_id: parentRaw ? Number(parentRaw) : null,
    sort_order: sortRaw === "" ? 0 : parseInt(sortRaw, 10),
    is_active: document.getElementById("catActive").checked,
  };

  const btn = document.getElementById("catSaveBtn");
  startButtonLoading(btn, "Saving…");
  try {
    const editing = !!catState.id;
    const res = await api(editing ? "/admin/categories/" + catState.id : "/admin/categories", {
      method: editing ? "PATCH" : "POST",
      json: payload,
    });
    const id = res.data.id;

    try {
      if (catState.file) {
        const form = new FormData();
        form.append("image", catState.file);
        await api(`/admin/categories/${id}/image`, { method: "POST", form });
      } else if (catState.removeImage && editing) {
        await api(`/admin/categories/${id}/image`, { method: "DELETE" });
      }
    } catch (imgErr) {
      showToast("Saved, but the image failed: " + imgErr.message, "error");
    }

    closeModal("categoryModal");
    showToast(editing ? "Category updated." : "Category added.", "success");
    await loadCategories();
  } catch (e) {
    showToast(e.message, "error");
  } finally {
    stopButtonLoading(btn);
  }
}

/* ═══════════════ DELETE ═══════════════ */

async function deleteCategory(id) {
  const c = categoryById(id);
  if (!c) return;
  const ok = await confirmDialog(
    `Delete “${c.name}”? A category that still has sub-categories or items cannot be deleted — hide it instead.`,
    { title: "Delete category", okText: "Delete" },
  );
  if (!ok) return;

  try {
    await api("/admin/categories/" + id, { method: "DELETE" });
    showToast("Category deleted.", "success");
    await loadCategories();
  } catch (e) {
    showToast(e.message, "error");
  }
}