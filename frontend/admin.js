let currentUser = null;
const apiRequest = window.apiRequest;
const setMessage = window.setMessage;
const createUserForm = document.getElementById("createUserForm");
const createUserMessage = document.getElementById("createUserMessage");
const adminUsersList = document.getElementById("adminUsersList");
const adminUsersMessage = document.getElementById("adminUsersMessage");
const adminUsersSummary = document.getElementById("adminUsersSummary");
const resetPasswordDialog = document.getElementById("resetPasswordDialog");
const resetPasswordForm = document.getElementById("resetPasswordForm");
const resetPasswordInput = document.getElementById("resetPasswordInput");
const resetPasswordHint = document.getElementById("resetPasswordHint");
const resetPasswordMessage = document.getElementById("resetPasswordMessage");
let resetPasswordUsername = null;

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
    passwordBadge.textContent = "Cambio de contraseña pendiente";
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
  resetButton.textContent = "Restablecer contraseña";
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
    setMessage(createUserMessage, "Cuenta creada. La persona deberá cambiar la contraseña al entrar.", "success");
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
  resetPasswordUsername = user.username;
  resetPasswordForm.reset();
  setMessage(resetPasswordMessage, "");
  resetPasswordHint.textContent = `Define una contraseña temporal para ${user.display_name} (@${user.username}).`;
  resetPasswordDialog.showModal();
  resetPasswordInput.focus();
}

document.getElementById("cancelResetPassword").addEventListener("click", () => resetPasswordDialog.close());
resetPasswordDialog.addEventListener("click", (event) => {
  if (event.target === resetPasswordDialog) resetPasswordDialog.close();
});

resetPasswordForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!resetPasswordUsername) return;
  const confirmButton = document.getElementById("confirmResetPassword");
  confirmButton.disabled = true;
  try {
    await apiRequest(`/admin/users/${encodeURIComponent(resetPasswordUsername)}/password`, {
      method: "POST",
      body: JSON.stringify({ password: resetPasswordInput.value }),
    });
    const username = resetPasswordUsername;
    resetPasswordUsername = null;
    resetPasswordDialog.close();
    await loadAdminUsers();
    setMessage(adminUsersMessage, `Contraseña restablecida para ${username}. Se solicitará cambiarla al ingresar.`, "success");
  } catch (error) {
    setMessage(resetPasswordMessage, error.message || "No se pudo restablecer la contraseña.");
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
  await loadAdminUsers();
}

initialize();
