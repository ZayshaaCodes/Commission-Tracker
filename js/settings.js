import { $, esc, safeAttr, safeColor } from './utils.js';
import { state, getService, getServiceGroup, isFlatPayout, saveState } from './state.js';
import { render, applyBranding } from './app.js';
import { flushSync } from './firebase.js';
import defaultLogo from '../Logo_a_ds.png';

const MAX_LOGO_BYTES = 256 * 1024;
let brandingBound = false;

function bindBranding() {
  if (brandingBound) return;
  brandingBound = true;

  const fileInput = $('logoFileInput');
  const uploadBtn = $('uploadLogoBtn');
  const removeBtn = $('removeLogoBtn');
  const nameInput = $('shopDisplayName');

  uploadBtn.onclick = () => fileInput.click();

  fileInput.onchange = () => {
    const file = fileInput.files[0];
    if (!file) return;
    if (file.size > MAX_LOGO_BYTES) {
      alert('Logo must be under 256 KB.');
      fileInput.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      state.shopLogo = reader.result;
      saveState();
      applyBranding();
      renderBrandingUI();
    };
    reader.readAsDataURL(file);
    fileInput.value = '';
  };

  removeBtn.onclick = () => {
    state.shopLogo = '';
    saveState();
    applyBranding();
    renderBrandingUI();
  };

  nameInput.onchange = () => {
    state.shopName = nameInput.value.trim().slice(0, 48);
    saveState();
    applyBranding();
  };
}

function renderBrandingUI() {
  const preview = $('logoPreview');
  const removeBtn = $('removeLogoBtn');
  const nameInput = $('shopDisplayName');

  preview.src = state.shopLogo || defaultLogo;
  removeBtn.style.display = state.shopLogo ? '' : 'none';
  nameInput.value = state.shopName || '';
}

export function renderSettings() {
  // Roles
  const rolesEl = $('rolesEditor');
  rolesEl.innerHTML = '';
  for (const role of state.roles) {
    const div = document.createElement('div');
    div.className = 'role-row';
    div.dataset.roleRow = role.id;
    div.innerHTML = `
      <span class="svc-drag-handle role-drag-handle" title="Drag to reorder">&#8942;&#8942;</span>
      <input class="role-color-input" type="color" value="${role.color}" data-role-color="${safeAttr(role.id)}" />
      <input class="role-name-input" value="${esc(role.name)}" data-role-name="${safeAttr(role.id)}" placeholder="Name" />
      <input class="role-pct-input" type="number" value="${role.commission}" data-role-pct="${safeAttr(role.id)}" placeholder="%" min="0" max="100" />
      <span style="color:#a0a0a0;font-size:12px;">%</span>
      <button class="role-delete" data-role-delete="${safeAttr(role.id)}" title="Remove">&times;</button>
    `;
    rolesEl.appendChild(div);
  }

  rolesEl.onchange = (e) => {
    const nameInput = e.target.closest('[data-role-name]');
    const pctInput = e.target.closest('[data-role-pct]');
    const colorInput = e.target.closest('[data-role-color]');

    if (nameInput) {
      const role = state.roles.find(r => r.id === nameInput.dataset.roleName);
      if (role) { role.name = nameInput.value.slice(0, 64); saveState(); }
    }
    if (pctInput) {
      const role = state.roles.find(r => r.id === pctInput.dataset.rolePct);
      if (role) { role.commission = Math.max(0, Math.min(100, parseFloat(pctInput.value) || 0)); saveState(); }
    }
    if (colorInput) {
      const role = state.roles.find(r => r.id === colorInput.dataset.roleColor);
      if (role) { role.color = safeColor(colorInput.value); saveState(); }
    }
  };

  rolesEl.onclick = (e) => {
    const del = e.target.closest('[data-role-delete]');
    if (del) {
      state.roles = state.roles.filter(r => r.id !== del.dataset.roleDelete);
      render();
      flushSync();
    }
  };

  // Drag-to-reorder roles (bind once). Role order drives the role dropdowns
  // and the by-role sorting on the dashboard and employee list.
  if (!rolesEl._dragBound) {
    rolesEl._dragBound = true;
    let dragRow = null;
    const clearDropMarks = () => rolesEl.querySelectorAll('.role-drop-above,.role-drop-below')
      .forEach(r => r.classList.remove('role-drop-above', 'role-drop-below'));
    rolesEl.addEventListener('mousedown', (e) => {
      const row = e.target.closest('[data-role-row]');
      // Only the handle starts a drag, so text in the inputs stays selectable
      if (row) row.draggable = !!e.target.closest('.role-drag-handle');
    });
    rolesEl.addEventListener('dragstart', (e) => {
      const row = e.target.closest('[data-role-row]');
      if (!row) { e.preventDefault(); return; }
      dragRow = row;
      row.classList.add('role-dragging');
      e.dataTransfer.effectAllowed = 'move';
    });
    rolesEl.addEventListener('dragover', (e) => {
      if (!dragRow) return;
      e.preventDefault();
      const row = e.target.closest('[data-role-row]');
      if (!row || row === dragRow) return;
      clearDropMarks();
      const rect = row.getBoundingClientRect();
      row.classList.add(e.clientY < rect.top + rect.height / 2 ? 'role-drop-above' : 'role-drop-below');
    });
    rolesEl.addEventListener('drop', (e) => {
      e.preventDefault();
      const row = e.target.closest('[data-role-row]');
      if (!row || !dragRow || row === dragRow) return;
      const fromIdx = state.roles.findIndex(r => r.id === dragRow.dataset.roleRow);
      if (fromIdx < 0) return;
      const rect = row.getBoundingClientRect();
      const above = e.clientY < rect.top + rect.height / 2;
      const [moved] = state.roles.splice(fromIdx, 1);
      const toIdx = state.roles.findIndex(r => r.id === row.dataset.roleRow);
      if (toIdx < 0) { state.roles.splice(fromIdx, 0, moved); return; }
      state.roles.splice(above ? toIdx : toIdx + 1, 0, moved);
      saveState();
      flushSync();
      // Force the add-employee role dropdown to rebuild in the new order
      const roleSelect = $('newEmpRole');
      if (roleSelect) roleSelect.innerHTML = '';
      render();
    });
    rolesEl.addEventListener('dragend', () => {
      if (dragRow) { dragRow.classList.remove('role-dragging'); dragRow.draggable = false; }
      dragRow = null;
      clearDropMarks();
    });
  }

  // Services
  const svcEl = $('servicesEditor');
  svcEl.innerHTML = '';

  // Build group options for dropdown
  const groupOptions = state.serviceGroups
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map(g => `<option value="${safeAttr(g.id)}">${esc(g.name)}</option>`)
    .join('');

  for (const svc of state.services) {
    // Flat payouts pay a fixed amount (Price column) - event price, commission and group don't apply
    const flat = isFlatPayout(svc);
    const na = flat ? 'disabled title="Not used for flat payouts"' : '';
    const tr = document.createElement('tr');
    tr.dataset.svcRow = svc.id;
    if (flat) tr.classList.add('svc-flat-row');
    tr.innerHTML = `
      <td class="svc-drag-cell"><span class="svc-drag-handle">&#8942;&#8942;</span></td>
      <td><input value="${esc(svc.name)}" data-svc-name="${safeAttr(svc.id)}" style="width:150px;padding:6px 8px;font-size:13px;" /></td>
      <td><input type="number" value="${svc.price}" data-svc-price="${safeAttr(svc.id)}" style="width:60px;padding:6px 8px;font-size:13px;" min="0" ${flat ? 'title="Payout per unit"' : ''} /></td>
      <td><input type="number" value="${svc.eventPrice ?? svc.price}" data-svc-event="${safeAttr(svc.id)}" style="width:60px;padding:6px 8px;font-size:13px;" min="0" ${na} /></td>
      <td><input type="number" value="${svc.commission || 0}" data-svc-comm="${safeAttr(svc.id)}" style="width:60px;padding:6px;font-size:13px;" min="0" placeholder="0" ${na} /></td>
      <td>
        <select data-svc-cat="${safeAttr(svc.id)}" style="padding:6px;font-size:12px;">
          <option value="inventory" ${svc.category === 'inventory' ? 'selected' : ''}>Inventory</option>
          <option value="service" ${svc.category === 'service' ? 'selected' : ''}>Service</option>
          <option value="flat" ${flat ? 'selected' : ''}>Flat Payout</option>
        </select>
      </td>
      <td>
        <select data-svc-group="${safeAttr(svc.id)}" style="padding:6px;font-size:12px;" ${na}>
          <option value="" ${!svc.group ? 'selected' : ''}>None</option>
          ${groupOptions}
        </select>
      </td>
      <td><button class="role-delete" data-svc-delete="${safeAttr(svc.id)}" title="Remove">&times;</button></td>
    `;
    // Set group dropdown value after building (handles ids with special chars)
    const groupSelect = tr.querySelector(`[data-svc-group]`);
    if (groupSelect && svc.group) groupSelect.value = svc.group;
    svcEl.appendChild(tr);
  }

  svcEl.onchange = (e) => {
    const nameIn = e.target.closest('[data-svc-name]');
    const priceIn = e.target.closest('[data-svc-price]');
    const eventIn = e.target.closest('[data-svc-event]');
    const commIn = e.target.closest('[data-svc-comm]');
    const catIn = e.target.closest('[data-svc-cat]');
    const groupIn = e.target.closest('[data-svc-group]');

    if (nameIn) { const s = getService(nameIn.dataset.svcName); if (s) s.name = nameIn.value.slice(0, 64); }
    if (priceIn) { const s = getService(priceIn.dataset.svcPrice); if (s) s.price = Math.max(0, parseFloat(priceIn.value) || 0); }
    if (eventIn) { const s = getService(eventIn.dataset.svcEvent); if (s) s.eventPrice = Math.max(0, parseFloat(eventIn.value) || 0); }
    if (commIn) { const s = getService(commIn.dataset.svcComm); if (s) s.commission = Math.max(0, parseFloat(commIn.value) || 0); }
    if (groupIn) { const s = getService(groupIn.dataset.svcGroup); if (s) s.group = groupIn.value; }
    saveState();
    // Category changes which columns apply, so redraw the rows
    if (catIn) {
      const s = getService(catIn.dataset.svcCat);
      if (s) { s.category = catIn.value; saveState(); renderSettings(); }
    }
  };

  svcEl.onclick = (e) => {
    const del = e.target.closest('[data-svc-delete]');
    if (del) {
      state.services = state.services.filter(s => s.id !== del.dataset.svcDelete);
      render();
      flushSync();
    }
  };

  // Drag-to-reorder services (bind once)
  if (!svcEl._dragBound) {
    svcEl._dragBound = true;
    let dragRow = null;
    svcEl.addEventListener('mousedown', (e) => {
      const handle = e.target.closest('.svc-drag-handle');
      const tr = e.target.closest('tr[data-svc-row]');
      if (handle && tr) {
        tr.draggable = true;
      } else if (tr) {
        tr.draggable = false;
      }
    });
    svcEl.addEventListener('dragstart', (e) => {
      const tr = e.target.closest('tr[data-svc-row]');
      if (!tr) { e.preventDefault(); return; }
      dragRow = tr;
      tr.classList.add('svc-dragging');
      e.dataTransfer.effectAllowed = 'move';
    });
    svcEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      const tr = e.target.closest('tr[data-svc-row]');
      if (!tr || tr === dragRow) return;
      svcEl.querySelectorAll('.svc-drop-above,.svc-drop-below').forEach(r => r.classList.remove('svc-drop-above', 'svc-drop-below'));
      const rect = tr.getBoundingClientRect();
      const mid = rect.top + rect.height / 2;
      tr.classList.add(e.clientY < mid ? 'svc-drop-above' : 'svc-drop-below');
    });
    svcEl.addEventListener('dragleave', (e) => {
      const tr = e.target.closest('tr[data-svc-row]');
      if (tr) tr.classList.remove('svc-drop-above', 'svc-drop-below');
    });
    svcEl.addEventListener('drop', (e) => {
      e.preventDefault();
      const tr = e.target.closest('tr[data-svc-row]');
      if (!tr || !dragRow || tr === dragRow) return;
      const fromId = dragRow.dataset.svcRow;
      const toId = tr.dataset.svcRow;
      const fromIdx = state.services.findIndex(s => s.id === fromId);
      const toIdx = state.services.findIndex(s => s.id === toId);
      if (fromIdx < 0 || toIdx < 0) return;
      const [moved] = state.services.splice(fromIdx, 1);
      const rect = tr.getBoundingClientRect();
      const insertIdx = e.clientY < rect.top + rect.height / 2 ? toIdx : toIdx + (fromIdx < toIdx ? 0 : 1);
      state.services.splice(insertIdx, 0, moved);
      saveState();
      flushSync();
      renderSettings();
    });
    svcEl.addEventListener('dragend', () => {
      if (dragRow) dragRow.classList.remove('svc-dragging');
      dragRow = null;
      svcEl.querySelectorAll('.svc-drop-above,.svc-drop-below').forEach(r => r.classList.remove('svc-drop-above', 'svc-drop-below'));
    });
  }

  // Branding
  bindBranding();
  renderBrandingUI();

  // Service Groups
  renderGroups();
}

function renderGroups() {
  const el = $('groupsEditor');
  if (!el) return;
  el.innerHTML = '';

  const sorted = [...state.serviceGroups].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  for (const grp of sorted) {
    const count = state.services.filter(s => s.group === grp.id && !isFlatPayout(s)).length;
    const div = document.createElement('div');
    div.className = 'role-row';
    div.innerHTML = `
      <input class="role-color-input" type="color" value="${safeColor(grp.color)}" data-grp-color="${safeAttr(grp.id)}" />
      <input class="role-name-input" value="${esc(grp.name)}" data-grp-name="${safeAttr(grp.id)}" placeholder="Group name" />
      <input class="role-pct-input" type="number" value="${grp.sortOrder ?? 0}" data-grp-order="${safeAttr(grp.id)}" title="Sort order" min="0" max="999" style="width:50px;" />
      <span style="color:#a0a0a0;font-size:11px;white-space:nowrap;">${count} svc</span>
      <button class="role-delete" data-grp-delete="${safeAttr(grp.id)}" title="Remove">&times;</button>
    `;
    el.appendChild(div);
  }

  el.onchange = (e) => {
    const nameIn = e.target.closest('[data-grp-name]');
    const colorIn = e.target.closest('[data-grp-color]');
    const orderIn = e.target.closest('[data-grp-order]');

    if (nameIn) {
      const g = getServiceGroup(nameIn.dataset.grpName);
      if (g) { g.name = nameIn.value.slice(0, 48); saveState(); }
    }
    if (colorIn) {
      const g = getServiceGroup(colorIn.dataset.grpColor);
      if (g) { g.color = safeColor(colorIn.value); saveState(); }
    }
    if (orderIn) {
      const g = getServiceGroup(orderIn.dataset.grpOrder);
      if (g) { g.sortOrder = Math.max(0, parseInt(orderIn.value) || 0); saveState(); }
    }
  };

  el.onclick = (e) => {
    const del = e.target.closest('[data-grp-delete]');
    if (del) {
      state.serviceGroups = state.serviceGroups.filter(g => g.id !== del.dataset.grpDelete);
      render();
      flushSync();
    }
  };
}
