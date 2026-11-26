let currentUser = null;
const apiRequest = window.apiRequest;
const setMessage = window.setMessage;
const createUserForm = document.getElementById("createUserForm");
const createUserMessage = document.getElementById("createUserMessage");
const adminUsersList = document.getElementById("adminUsersList");
const adminUsersMessage = document.getElementById("adminUsersMessage");
const adminUsersSummary = document.getElementById("adminUsersSummary");
const passwordRequestsList = document.getElementById("passwordRequestsList");
const passwordRequestsMessage = document.getElementById("passwordRequestsMessage");
const passwordRequestsSummary = document.getElementById("passwordRequestsSummary");
const resetPasswordDialog = document.getElementById("resetPasswordDialog");
const resetPasswordForm = document.getElementById("resetPasswordForm");
const resetPasswordInput = document.getElementById("resetPasswordInput");
const resetPasswordHint = document.getElementById("resetPasswordHint");
const resetPasswordMessage = document.getElementById("resetPasswordMessage");
let passwordAction = null;

function appendOption(select, value, label, selected) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label;
  option.selected = selected;
  select.appendChild(option);
}

function makeAdminUserRow(user) {
  const row = document.createElement("article");
  row.className = "admin-user-row";

  const summary = document.createElement("div");
  summary.className = "admin-user-summary";
  const identity = document.createElement("div");
  const name = document.createElement("p");
  name.className = "admin-user-name";
  name.textContent = user.display_name;
  const username = document.createElement("p");
  username.className = "admin-user-username";
  username.textContent = user.username;
  identity.append(name, username);
  const badges = document.createElement("div");
  badges.className = "user-badges";
  const roleBadge = document.createElement("span");
  roleBadge.className = `user-badge ${user.role === "admin" ? "is-admin" : "is-doctor"}`;
  roleBadge.textContent = user.role === "admin" ? "Administrador" : "Doctor";
  const statusBadge = document.createElement("span");
  statusBadge.className = `user-badge ${user.active ? "is-active" : "is-inactive"}`;
  statusBadge.textContent = user.active ? "Cuenta activa" : "Desactivada";
  badges.append(roleBadge, statusBadge);
  if (user.must_change_password) {
    const passwordBadge = document.createElement("span");
    passwordBadge.className = "user-badge is-pending";
    passwordBadge.textContent = user.role === "doctor"
      ? "Debe solicitar una contraseña al administrador"
      : "Cambio de contraseña pendiente";
    badges.appendChild(passwordBadge);
  }
  if (user.username === currentUser.username) {
    const sessionBadge = document.createElement("span");
    sessionBadge.className = "user-badge is-current-session";
    sessionBadge.textContent = "Sesión actual";
    badges.appendChild(sessionBadge);
  }
  summary.append(identity, badges);
  row.appendChild(summary);

  const form = document.createElement("form");
  form.className = "user-edit-form";
  form.dataset.username = user.username;

  const nameLabel = document.createElement("label");
  nameLabel.textContent = "Nombre visible";
  const nameInput = document.createElement("input");
  nameInput.name = "display_name";
  nameInput.value = user.display_name;
  nameInput.maxLength = 100;
  nameInput.required = true;
  nameLabel.appendChild(nameInput);

  const roleLabel = document.createElement("label");
  roleLabel.textContent = "Perfil";
  const roleSelect = document.createElement("select");
  roleSelect.name = "role";
  appendOption(roleSelect, "doctor", "Doctor", user.role === "doctor");
  appendOption(roleSelect, "admin", "Administrador", user.role === "admin");
  roleLabel.appendChild(roleSelect);

  const activeLabel = document.createElement("label");
  activeLabel.textContent = "Estado";
  const activeSelect = document.createElement("select");
  activeSelect.name = "active";
  appendOption(activeSelect, "true", "Activo", user.active);
  appendOption(activeSelect, "false", "Desactivado", !user.active);
  activeLabel.appendChild(activeSelect);
  form.append(nameLabel, roleLabel, activeLabel);

  const actions = document.createElement("div");
  actions.className = "user-actions";
  const saveButton = document.createElement("button");
  saveButton.className = "secondary-btn";
  saveButton.type = "submit";
  saveButton.textContent = "Guardar cambios";

  const resetButton = document.createElement("button");
  resetButton.className = "secondary-btn";
  resetButton.type = "button";
  resetButton.textContent = "Establecer contraseña";
  resetButton.addEventListener("click", () => openResetPassword(user));

  actions.append(saveButton, resetButton);
  if (user.username !== currentUser.username) {
    const deleteButton = document.createElement("button");
    deleteButton.className = "danger-btn";
    deleteButton.type = "button";
    deleteButton.textContent = "Eliminar cuenta";
    deleteButton.addEventListener("click", () => removeUser(user.username));
    actions.appendChild(deleteButton);
  }
  form.appendChild(actions);
  form.addEventListener("submit", (event) => updateUser(event, form));
  row.appendChild(form);
  return row;
}

async function loadAdminUsers() {
  setMessage(adminUsersMessage, "Cargando cuentas…", "info");
  adminUsersSummary.textContent = "Cargando…";
  adminUsersList.setAttribute("aria-busy", "true");
  adminUsersList.replaceChildren();
  try {
    const data = await apiRequest("/admin/users");
    if (!Array.isArray(data.users)) {
      throw new Error("La respuesta del servidor no incluye la lista de cuentas esperada.");
    }
    const activeCount = data.users.filter((user) => user.active).length;
    adminUsersSummary.textContent = `${data.users.length} cuentas · ${activeCount} activas`;
    setMessage(adminUsersMessage, "");
    if (!data.users.length) {
      const emptyState = document.createElement("p");
      emptyState.className = "admin-empty-state";
      emptyState.textContent = "No hay cuentas en el archivo local de usuarios. Crea una cuenta desde el formulario.";
      adminUsersList.appendChild(emptyState);
      return;
    }
    for (const user of data.users) adminUsersList.appendChild(makeAdminUserRow(user));
  } catch (error) {
    adminUsersSummary.textContent = "No disponible";
    setMessage(adminUsersMessage, error.message || "No se pudieron cargar las cuentas.");
  } finally {
    adminUsersList.setAttribute("aria-busy", "false");
  }
}

function formatRequestDate(timestamp) {
  if (!timestamp) return "Fecha no disponible";
  return new Intl.DateTimeFormat("es-EC", { dateStyle: "medium", timeStyle: "short" })
    .format(new Date(timestamp * 1000));
}

function makePasswordRequestCard(passwordRequest) {
  const card = document.createElement("article");
  card.className = "admin-request-card";

  const heading = document.createElement("div");
  heading.className = "admin-request-heading";
  const identity = document.createElement("div");
  const name = document.createElement("h4");
  name.className = "admin-user-name";
  name.textContent = passwordRequest.display_name;
  const username = document.createElement("p");
  username.className = "admin-user-username";
  username.textContent = `@${passwordRequest.username}`;
  identity.append(name, username);

  const badge = document.createElement("span");
  const statusLabels = {
    pending: ["Pendiente", "is-pending"],
    approved: ["Aprobada", "is-active"],
    rejected: ["Rechazada", "is-inactive"],
  };
  const [statusLabel, statusClass] = statusLabels[passwordRequest.status] || ["Desconocido", "is-inactive"];
  badge.className = `user-badge ${statusClass}`;
  badge.textContent = statusLabel;
  heading.append(identity, badge);
  card.appendChild(heading);

  const submitted = document.createElement("p");
  submitted.className = "admin-request-date";
  submitted.textContent = `Enviada: ${formatRequestDate(passwordRequest.created_at)}`;
  card.appendChild(submitted);

  const reason = document.createElement("p");
  reason.className = "admin-request-reason";
  reason.textContent = passwordRequest.reason || "El doctor no indicó un motivo.";
  card.appendChild(reason);

  if (passwordRequest.status !== "pending") {
    const resolution = document.createElement("p");
    resolution.className = "admin-request-date";
    const action = passwordRequest.status === "approved" ? "Aprobada" : "Rechazada";
    resolution.textContent = `${action} por ${passwordRequest.reviewed_by || "administrador"} · ${formatRequestDate(passwordRequest.reviewed_at)}`;
    card.appendChild(resolution);
    if (passwordRequest.resolution_note) {
      const note = document.createElement("p");
      note.className = "admin-request-reason";
      note.textContent = passwordRequest.resolution_note;
      card.appendChild(note);
    }
    return card;
  }

  const actions = document.createElement("div");
  actions.className = "admin-request-actions";
  const approveButton = document.createElement("button");
  approveButton.className = "primary-btn";
  approveButton.type = "button";
  approveButton.textContent = "Aprobar y establecer contraseña";
  approveButton.addEventListener("click", () => openApprovalPassword(passwordRequest));
  const rejectButton = document.createElement("button");
  rejectButton.className = "danger-btn";
  rejectButton.type = "button";
  rejectButton.textContent = "Rechazar solicitud";
  rejectButton.addEventListener("click", () => rejectPasswordRequest(passwordRequest));
  actions.append(approveButton, rejectButton);
  card.appendChild(actions);
  return card;
}

async function loadPasswordRequests() {
  setMessage(passwordRequestsMessage, "Cargando solicitudes…", "info");
  passwordRequestsSummary.textContent = "Cargando…";
  passwordRequestsList.replaceChildren();
  try {
    const data = await apiRequest("/admin/password-requests");
    if (!Array.isArray(data.requests)) throw new Error("La respuesta del servidor no incluye las solicitudes esperadas.");
    const pendingCount = data.requests.filter((item) => item.status === "pending").length;
    passwordRequestsSummary.textContent = `${pendingCount} pendientes · ${data.requests.length} en total`;
    setMessage(passwordRequestsMessage, "");
    if (!data.requests.length) {
      const emptyState = document.createElement("p");
      emptyState.className = "admin-empty-state";
      emptyState.textContent = "Todavía no hay solicitudes de cambio de contraseña.";
      passwordRequestsList.appendChild(emptyState);
      return;
    }
    for (const item of data.requests) passwordRequestsList.appendChild(makePasswordRequestCard(item));
  } catch (error) {
    passwordRequestsSummary.textContent = "No disponible";
    setMessage(passwordRequestsMessage, error.message || "No se pudieron cargar las solicitudes.");
  }
}

createUserForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage(createUserMessage, "");
  const values = new FormData(createUserForm);
  try {
    await apiRequest("/admin/users", {
      method: "POST",
      body: JSON.stringify(Object.fromEntries(values.entries())),
    });
    createUserForm.reset();
    setMessage(createUserMessage, "Cuenta creada. La contraseña de un doctor solo podrá establecerla un administrador.", "success");
    await loadAdminUsers();
  } catch (error) {
    setMessage(createUserMessage, error.message || "No se pudo crear la cuenta.");
  }
});

async function updateUser(event, form) {
  event.preventDefault();
  const values = new FormData(form);
  const username = form.dataset.username;
  try {
    await apiRequest(`/admin/users/${encodeURIComponent(username)}`, {
      method: "PATCH",
      body: JSON.stringify({
        display_name: values.get("display_name"),
        role: values.get("role"),
        active: values.get("active") === "true",
      }),
    });
    await loadAdminUsers();
    setMessage(adminUsersMessage, `Cambios guardados para ${username}.`, "success");
  } catch (error) {
    setMessage(adminUsersMessage, error.message || "No se pudieron guardar los cambios.");
  }
}

function openResetPassword(user) {
  passwordAction = { type: "reset", username: user.username };
  resetPasswordForm.reset();
  setMessage(resetPasswordMessage, "");
  document.getElementById("resetPasswordTitle").textContent = "Establecer contraseña";
  document.getElementById("confirmResetPassword").textContent = "Guardar contraseña";
  resetPasswordHint.textContent = `Establece la nueva contraseña de ${user.display_name} (@${user.username}).`;
  resetPasswordDialog.showModal();
  resetPasswordInput.focus();
}

function openApprovalPassword(passwordRequest) {
  passwordAction = {
    type: "approve-request",
    requestId: passwordRequest.request_id,
    username: passwordRequest.username,
  };
  resetPasswordForm.reset();
  setMessage(resetPasswordMessage, "");
  document.getElementById("resetPasswordTitle").textContent = "Aprobar solicitud";
  document.getElementById("confirmResetPassword").textContent = "Aprobar y guardar";
  resetPasswordHint.textContent = `Aprueba la solicitud de ${passwordRequest.display_name} (@${passwordRequest.username}) y establece su contraseña.`;
  resetPasswordDialog.showModal();
  resetPasswordInput.focus();
}

async function rejectPasswordRequest(passwordRequest) {
  if (!window.confirm(`¿Rechazar la solicitud de cambio de contraseña de ${passwordRequest.display_name}?`)) return;
  try {
    await apiRequest(`/admin/password-requests/${encodeURIComponent(passwordRequest.request_id)}/reject`, {
      method: "POST",
      body: JSON.stringify({ note: "Solicitud rechazada por el administrador." }),
    });
    await loadPasswordRequests();
    setMessage(passwordRequestsMessage, `Solicitud de @${passwordRequest.username} rechazada.`, "success");
  } catch (error) {
    setMessage(passwordRequestsMessage, error.message || "No se pudo rechazar la solicitud.");
  }
}

document.getElementById("cancelResetPassword").addEventListener("click", () => resetPasswordDialog.close());
resetPasswordDialog.addEventListener("click", (event) => {
  if (event.target === resetPasswordDialog) resetPasswordDialog.close();
});

resetPasswordForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!passwordAction) return;
  const confirmButton = document.getElementById("confirmResetPassword");
  confirmButton.disabled = true;
  try {
    const action = passwordAction;
    if (action.type === "approve-request") {
      await apiRequest(`/admin/password-requests/${encodeURIComponent(action.requestId)}/approve`, {
        method: "POST",
        body: JSON.stringify({ new_password: resetPasswordInput.value }),
      });
    } else {
      await apiRequest(`/admin/users/${encodeURIComponent(action.username)}/password`, {
        method: "POST",
        body: JSON.stringify({ password: resetPasswordInput.value }),
      });
    }
    passwordAction = null;
    resetPasswordDialog.close();
    await Promise.all([loadAdminUsers(), loadPasswordRequests()]);
    if (action.type === "approve-request") {
      setMessage(passwordRequestsMessage, `Solicitud de @${action.username} aprobada; contraseña establecida. Comunícala al doctor por un canal seguro.`, "success");
    } else {
      setMessage(adminUsersMessage, `Contraseña establecida para @${action.username}.`, "success");
    }
  } catch (error) {
    setMessage(resetPasswordMessage, error.message || "No se pudo establecer la contraseña.");
  } finally {
    confirmButton.disabled = false;
  }
});

async function removeUser(username) {
  if (!window.confirm(`¿Eliminar la cuenta ${username}? No podrá volver a iniciar sesión.`)) return;
  try {
    await apiRequest(`/admin/users/${encodeURIComponent(username)}`, { method: "DELETE" });
    await loadAdminUsers();
    setMessage(adminUsersMessage, `Cuenta ${username} eliminada.`, "success");
  } catch (error) {
    setMessage(adminUsersMessage, error.message || "No se pudo eliminar la cuenta.");
  }
}

async function initialize() {
  currentUser = await window.requireUser({ admin: true });
  if (!currentUser) return;
  document.getElementById("currentUserName").textContent = currentUser.display_name;
  document.getElementById("currentUserRole").textContent = "Administrador";
  document.getElementById("currentUserUsername").textContent = `@${currentUser.username}`;
  document.body.classList.remove("route-pending");
  await Promise.all([loadAdminUsers(), loadPasswordRequests()]);
}

initialize();
