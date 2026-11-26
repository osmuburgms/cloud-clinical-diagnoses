let allRecords = [];
let currentUser = null;
let debounceTimer = null;
let previewUrl = null;
let currentModalId = null;
const apiRequest = window.apiRequest;
const setMessage = window.setMessage;

const doctorInput = document.getElementById("doctor");
const clinicForm = document.getElementById("clinicForm");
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

async function initialize() {
  currentUser = await window.requireUser();
  if (!currentUser) return;

  document.getElementById("currentUserName").textContent = currentUser.display_name;
  document.getElementById("currentUserRole").textContent = currentUser.role === "admin" ? "Administrador" : "Doctor";
  document.getElementById("currentUserUsername").textContent = `@${currentUser.username}`;
  const adminLink = document.getElementById("adminButton");
  if (currentUser.role === "admin") {
    adminLink.classList.remove("hidden");
  } else {
    adminLink.remove();
  }

  const isDoctor = currentUser.role === "doctor";
  doctorInput.readOnly = isDoctor;
  doctorInput.value = isDoctor ? currentUser.display_name : "";
  document.body.classList.remove("route-pending");
  await loadAllRecords();
}

initialize();
