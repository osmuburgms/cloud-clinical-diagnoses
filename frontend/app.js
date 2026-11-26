const API_PREFIX = "/api";
let allRecords = [];
let currentUser = null;
let debounceTimer = null;
let previewUrl = null;
let currentModalId = null;

const loginView = document.getElementById("loginView");
const passwordChangeView = document.getElementById("passwordChangeView");
const appView = document.getElementById("appView");
const loginForm = document.getElementById("loginForm");
const loginMessage = document.getElementById("loginMessage");
const passwordChangeForm = document.getElementById("passwordChangeForm");
const passwordChangeMessage = document.getElementById("passwordChangeMessage");
const passwordChangeHint = document.getElementById("passwordChangeHint");
const currentPasswordInput = document.getElementById("currentPassword");
const newPasswordInput = document.getElementById("newPassword");
const confirmPasswordInput = document.getElementById("confirmPassword");

const clinicForm = document.getElementById("clinicForm");
const doctorInput = document.getElementById("doctor");
const cardsContainer = document.getElementById("cardsContainer");
const previewContainer = document.getElementById("previewContainer");
const loadingText = document.getElementById("loadingText");
const formMessage = document.getElementById("formMessage");
const appMessage = document.getElementById("appMessage");
const filterTypeEl = document.getElementById("filterType");
const searchInputEl = document.getElementById("searchInput");

const modal = document.getElementById("modal");
const modalClose = document.getElementById("modalClose");
const modalImage = document.getElementById("modalImage");
const modalPaciente = document.getElementById("modalPaciente");
const modalDoctor = document.getElementById("modalDoctor");
const modalFecha = document.getElementById("modalFecha");
const modalDiagnostico = document.getElementById("modalDiagnostico");
const modalCedula = document.getElementById("modalCedula");
const modalDeleteBtn = document.getElementById("modalDeleteBtn");

const adminButton = document.getElementById("adminButton");
const adminPanel = document.getElementById("adminPanel");
const createUserForm = document.getElementById("createUserForm");
const createUserMessage = document.getElementById("createUserMessage");
const adminUsersList = document.getElementById("adminUsersList");
const adminUsersMessage = document.getElementById("adminUsersMessage");

function setMessage(element, message = "", type = "error") {
  if (!element) return;
  element.textContent = message;
  element.classList.remove("is-error", "is-success");
  if (!message) {
    element.classList.add("hidden");
    return;
  }
  element.classList.remove("hidden");
  element.classList.add(type === "success" ? "is-success" : "is-error");
}

function setView(activeView) {
  for (const view of [loginView, passwordChangeView, appView]) {
    view.classList.toggle("hidden", view !== activeView);
  }
}

async function apiRequest(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  headers.set("Accept", "application/json");

  const response = await fetch(`${API_PREFIX}${path}`, {
    credentials: "same-origin",
    ...options,
    headers,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("/auth/login") && !path.startsWith("/auth/me")) {
      currentUser = null;
      setView(loginView);
      setMessage(loginMessage, "Tu sesión terminó. Inicia sesión nuevamente.");
    }
    throw new Error(body.error || `Error HTTP ${response.status}`);
  }
  return body;
}

function showPasswordChange(user) {
  currentUser = user;
  passwordChangeHint.textContent = `Hola, ${user.display_name}. Define una contraseña personal para continuar.`;
  passwordChangeForm.reset();
  setMessage(passwordChangeMessage, "");
  setView(passwordChangeView);
  currentPasswordInput.focus();
}

async function showApplication(user) {
  currentUser = user;
  setView(appView);
  document.getElementById("currentUserName").textContent = user.display_name;
  document.getElementById("currentUserRole").textContent = user.role === "admin" ? "Administrador" : "Doctor";
  adminButton.classList.toggle("hidden", user.role !== "admin");
  adminPanel.classList.add("hidden");

  const isDoctor = user.role === "doctor";
  doctorInput.readOnly = isDoctor;
  doctorInput.value = isDoctor ? user.display_name : "";
  await loadAllRecords();
}

async function acceptUser(user) {
  setMessage(loginMessage, "");
  document.getElementById("loginPassword").value = "";
  if (user.must_change_password) {
    showPasswordChange(user);
  } else {
    await showApplication(user);
  }
}

async function logout() {
  try {
    await fetch(`${API_PREFIX}/auth/logout`, { method: "POST", credentials: "same-origin" });
  } finally {
    currentUser = null;
    allRecords = [];
    adminPanel.classList.add("hidden");
    loginForm.reset();
    setMessage(loginMessage, "");
    setView(loginView);
    document.getElementById("loginUsername").focus();
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = document.getElementById("loginButton");
  button.disabled = true;
  button.textContent = "Validando…";
  setMessage(loginMessage, "");
  try {
    const data = await apiRequest("/auth/login", {
      method: "POST",
      body: JSON.stringify({
        username: document.getElementById("loginUsername").value,
        password: document.getElementById("loginPassword").value,
      }),
    });
    await acceptUser(data.user);
  } catch (error) {
    setMessage(loginMessage, error.message || "No se pudo iniciar sesión.");
  } finally {
    button.disabled = false;
    button.textContent = "Iniciar sesión";
  }
});

passwordChangeForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage(passwordChangeMessage, "");
  if (newPasswordInput.value !== confirmPasswordInput.value) {
    setMessage(passwordChangeMessage, "Las contraseñas nuevas no coinciden.");
    return;
  }
  if (newPasswordInput.value.length < 12) {
    setMessage(passwordChangeMessage, "La nueva contraseña debe tener al menos 12 caracteres.");
    return;
  }

  const button = document.getElementById("passwordChangeButton");
  button.disabled = true;
  try {
    const data = await apiRequest("/auth/password", {
      method: "POST",
      body: JSON.stringify({
        current_password: currentPasswordInput.value,
        new_password: newPasswordInput.value,
      }),
    });
    passwordChangeForm.reset();
    setMessage(passwordChangeMessage, "Contraseña actualizada.", "success");
    await showApplication(data.user);
  } catch (error) {
    setMessage(passwordChangeMessage, error.message || "No se pudo cambiar la contraseña.");
  } finally {
    button.disabled = false;
  }
});

document.getElementById("passwordChangeLogout").addEventListener("click", logout);
document.getElementById("logoutButton").addEventListener("click", logout);
document.getElementById("changePasswordButton").addEventListener("click", () => {
  if (currentUser) showPasswordChange({ ...currentUser, must_change_password: true });
});

// Vista previa local de la imagen antes de subirla.
document.querySelector('input[name="imagen"]').addEventListener("change", (event) => {
  const file = event.target.files[0];
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewContainer.replaceChildren();
  if (!file) return;
  previewUrl = URL.createObjectURL(file);
  const image = document.createElement("img");
  image.src = previewUrl;
  image.alt = "Vista previa de la imagen médica";
  previewContainer.appendChild(image);
});

clinicForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage(formMessage, "");
  const formData = new FormData(clinicForm);
  const cedula = String(formData.get("cedula") || "").replace(/\D/g, "");
  formData.set("cedula", cedula);
  if (!/^\d{10}$/.test(cedula)) {
    setMessage(formMessage, "La cédula debe tener 10 dígitos.");
    return;
  }

  loadingText.textContent = "Subiendo historia clínica…";
  loadingText.classList.remove("hidden");
  try {
    await apiRequest("/upload_record", { method: "POST", body: formData });
    clinicForm.reset();
    previewContainer.replaceChildren();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    if (currentUser?.role === "doctor") doctorInput.value = currentUser.display_name;
    setMessage(formMessage, "Historia clínica guardada.", "success");
    await loadAllRecords();
  } catch (error) {
    setMessage(formMessage, error.message || "No se pudo subir la historia clínica.");
  } finally {
    loadingText.classList.add("hidden");
  }
});

function maskCedula(value) {
  return value ? `••••••${String(value).slice(-4)}` : "";
}

function openRecord(record) {
  const metadata = record.metadata;
  currentModalId = record.id;
  modalImage.src = `data:image/png;base64,${record.image_base64}`;
  modalPaciente.textContent = metadata.paciente || "Historia clínica";
  modalDoctor.textContent = metadata.doctor || "";
  modalFecha.textContent = metadata.fecha || "";
  modalDiagnostico.textContent = metadata.diagnostico || "";
  modalCedula.textContent = maskCedula(metadata.cedula);
  modal.classList.remove("hidden");
  modalClose.focus();
}

function renderRecords(records) {
  cardsContainer.replaceChildren();
  if (!records.length) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = searchInputEl.value.trim()
      ? "No se encontraron historias para esa búsqueda."
      : "Aún no hay historias clínicas registradas.";
    cardsContainer.appendChild(empty);
    return;
  }

  for (const record of records) {
    const metadata = record.metadata || {};
    const card = document.createElement("article");
    card.className = "card";
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.setAttribute("aria-label", `Abrir historia clínica de ${metadata.paciente || "paciente"}`);

    const image = document.createElement("img");
    image.src = `data:image/png;base64,${record.image_base64}`;
    image.alt = `Imagen médica de ${metadata.paciente || "paciente"}`;
    card.appendChild(image);

    const name = document.createElement("h4");
    name.textContent = metadata.paciente || "Paciente";
    card.appendChild(name);

    const diagnosis = document.createElement("p");
    diagnosis.textContent = metadata.diagnostico || "Sin diagnóstico";
    card.appendChild(diagnosis);

    const identifier = document.createElement("p");
    identifier.className = "card__identifier";
    identifier.textContent = `Cédula: ${maskCedula(metadata.cedula)}`;
    card.appendChild(identifier);

    const actions = document.createElement("div");
    actions.className = "card__actions";
    const deleteButton = document.createElement("button");
    deleteButton.className = "danger-btn";
    deleteButton.type = "button";
    deleteButton.textContent = "Eliminar";
    deleteButton.addEventListener("click", (event) => {
      event.stopPropagation();
      handleDelete(record.id);
    });
    actions.appendChild(deleteButton);
    card.appendChild(actions);

    card.addEventListener("click", () => openRecord(record));
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openRecord(record);
      }
    });
    cardsContainer.appendChild(card);
  }
}

async function handleDelete(id, hard = false) {
  const prompt = hard
    ? `¿Eliminar definitivamente la historia ${id}? Esta acción no se puede deshacer.`
    : `¿Enviar la historia ${id} a la papelera?`;
  if (!window.confirm(prompt)) return;
  try {
    const suffix = hard ? "?hard=1" : "";
    await apiRequest(`/record/${encodeURIComponent(id)}${suffix}`, { method: "DELETE" });
    setMessage(appMessage, "Historia eliminada.", "success");
    await loadAllRecords();
    if (searchInputEl.value.trim()) await runSearch();
    modal.classList.add("hidden");
  } catch (error) {
    setMessage(appMessage, error.message || "No se pudo eliminar la historia.");
  }
}

modalClose.addEventListener("click", () => modal.classList.add("hidden"));
modal.addEventListener("click", (event) => {
  if (event.target === modal) modal.classList.add("hidden");
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") modal.classList.add("hidden");
});
modalDeleteBtn.addEventListener("click", async () => {
  if (currentModalId) await handleDelete(currentModalId);
});

async function loadAllRecords() {
  loadingText.textContent = "Obteniendo historias…";
  loadingText.classList.remove("hidden");
  setMessage(appMessage, "");
  try {
    const entries = await apiRequest("/records");
    const records = await Promise.all(entries.map(async ({ id }) => {
      try {
        const data = await apiRequest(`/decrypt_record/${encodeURIComponent(id)}`);
        return { id, ...data };
      } catch (error) {
        if (error.message.includes("sesión") || error.message.includes("Sesión")) throw error;
        return null;
      }
    }));
    allRecords = records.filter(Boolean);
    renderRecords(allRecords);
  } catch (error) {
    setMessage(appMessage, error.message || "Error al cargar las historias.");
  } finally {
    loadingText.classList.add("hidden");
  }
}

async function runSearch() {
  const query = searchInputEl.value.trim();
  if (!query) {
    renderRecords(allRecords);
    return;
  }
  loadingText.textContent = "Buscando…";
  loadingText.classList.remove("hidden");
  try {
    const params = new URLSearchParams({
      type: filterTypeEl.value,
      q: query,
      limit: "100",
    });
    const records = await apiRequest(`/search?${params}`);
    renderRecords(records);
  } catch (error) {
    setMessage(appMessage, error.message || "Error en la búsqueda.");
  } finally {
    loadingText.classList.add("hidden");
  }
}

searchInputEl.addEventListener("input", () => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(runSearch, 300);
});
filterTypeEl.addEventListener("change", runSearch);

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
  const badge = document.createElement("span");
  badge.className = `user-badge${user.active ? "" : " is-inactive"}`;
  badge.textContent = user.active ? (user.role === "admin" ? "Administrador" : "Doctor") : "Desactivado";
  summary.append(identity, badge);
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
  resetButton.addEventListener("click", () => resetUserPassword(user.username));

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
  setMessage(adminUsersMessage, "");
  adminUsersList.replaceChildren();
  try {
    const data = await apiRequest("/admin/users");
    if (!data.users.length) {
      setMessage(adminUsersMessage, "No hay cuentas registradas.", "success");
      return;
    }
    for (const user of data.users) adminUsersList.appendChild(makeAdminUserRow(user));
  } catch (error) {
    setMessage(adminUsersMessage, error.message || "No se pudieron cargar las cuentas.");
  }
}

adminButton.addEventListener("click", async () => {
  adminPanel.classList.toggle("hidden");
  if (!adminPanel.classList.contains("hidden")) await loadAdminUsers();
});
document.getElementById("closeAdminPanel").addEventListener("click", () => adminPanel.classList.add("hidden"));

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
    setMessage(adminUsersMessage, `Cambios guardados para ${username}.`, "success");
    await loadAdminUsers();
  } catch (error) {
    setMessage(adminUsersMessage, error.message || "No se pudieron guardar los cambios.");
  }
}

async function resetUserPassword(username) {
  const password = window.prompt("Escribe una contraseña temporal de al menos 12 caracteres:");
  if (password === null) return;
  if (password.length < 12) {
    setMessage(adminUsersMessage, "La contraseña temporal debe tener al menos 12 caracteres.");
    return;
  }
  try {
    await apiRequest(`/admin/users/${encodeURIComponent(username)}/password`, {
      method: "POST",
      body: JSON.stringify({ password }),
    });
    setMessage(adminUsersMessage, `Contraseña restablecida para ${username}. Se solicitará cambiarla al ingresar.`, "success");
    await loadAdminUsers();
  } catch (error) {
    setMessage(adminUsersMessage, error.message || "No se pudo restablecer la contraseña.");
  }
}

async function removeUser(username) {
  if (!window.confirm(`¿Eliminar la cuenta ${username}? No podrá volver a iniciar sesión.`)) return;
  try {
    await apiRequest(`/admin/users/${encodeURIComponent(username)}`, { method: "DELETE" });
    setMessage(adminUsersMessage, `Cuenta ${username} eliminada.`, "success");
    await loadAdminUsers();
  } catch (error) {
    setMessage(adminUsersMessage, error.message || "No se pudo eliminar la cuenta.");
  }
}

async function initialize() {
  setView(loginView);
  try {
    const data = await apiRequest("/auth/me");
    await acceptUser(data.user);
  } catch {
    document.getElementById("loginUsername").focus();
  }
}

initialize();
