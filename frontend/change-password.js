const passwordChangeForm = document.getElementById("passwordChangeForm");
const passwordChangeMessage = document.getElementById("passwordChangeMessage");
const currentPasswordInput = document.getElementById("currentPassword");
const newPasswordInput = document.getElementById("newPassword");
const confirmPasswordInput = document.getElementById("confirmPassword");
const doctorRequestPanel = document.getElementById("doctorPasswordRequestPanel");
const doctorRequestForm = document.getElementById("doctorPasswordRequestForm");
const doctorRequestMessage = document.getElementById("doctorPasswordRequestMessage");
const doctorRequestStatus = document.getElementById("doctorPasswordRequestStatus");
const doctorRequestSubmit = document.getElementById("submitPasswordRequest");
const doctorRequestReason = document.getElementById("passwordRequestReason");

function formatRequestDate(timestamp) {
  if (!timestamp) return "";
  return new Intl.DateTimeFormat("es-EC", { dateStyle: "medium", timeStyle: "short" })
    .format(new Date(timestamp * 1000));
}

function displayDoctorRequest(passwordRequest) {
  doctorRequestForm.classList.remove("hidden");
  doctorRequestSubmit.disabled = false;
  doctorRequestReason.readOnly = false;
  doctorRequestReason.value = "";
  doctorRequestSubmit.textContent = "Enviar solicitud";

  if (!passwordRequest) {
    window.setMessage(doctorRequestStatus, "");
    return;
  }

  if (passwordRequest.status === "pending") {
    window.setMessage(
      doctorRequestStatus,
      `Tu solicitud enviada el ${formatRequestDate(passwordRequest.created_at)} está pendiente de revisión por un administrador.`,
      "info",
    );
    doctorRequestReason.value = passwordRequest.reason || "";
    doctorRequestReason.readOnly = true;
    doctorRequestSubmit.disabled = true;
    doctorRequestSubmit.textContent = "Solicitud pendiente";
    return;
  }

  if (passwordRequest.status === "approved") {
    window.setMessage(
      doctorRequestStatus,
      `La solicitud fue aprobada el ${formatRequestDate(passwordRequest.reviewed_at)}. El administrador estableció tu nueva contraseña. Si necesitas otro cambio, puedes enviar una solicitud nueva.`,
      "success",
    );
    return;
  }

  const note = passwordRequest.resolution_note ? ` Nota del administrador: ${passwordRequest.resolution_note}` : "";
  window.setMessage(
    doctorRequestStatus,
    `La solicitud fue rechazada el ${formatRequestDate(passwordRequest.reviewed_at)}.${note} Puedes enviar una nueva solicitud.`,
    "info",
  );
}

async function loadDoctorRequest() {
  window.setMessage(doctorRequestStatus, "Consultando el estado de tu solicitud…", "info");
  try {
    const data = await window.apiRequest("/auth/password-request");
    displayDoctorRequest(data.request);
  } catch (error) {
    window.setMessage(doctorRequestStatus, error.message || "No se pudo consultar la solicitud.");
  }
}

async function initializePasswordPage() {
  const user = await window.requireUser();
  if (!user) return;

  document.getElementById("currentUserName").textContent = user.display_name;
  document.getElementById("currentUserRole").textContent = user.role === "admin" ? "Administrador" : "Doctor";
  document.getElementById("currentUserUsername").textContent = `@${user.username}`;

  const backLink = document.getElementById("passwordBackLink");
  const adminLink = document.getElementById("passwordAdminLink");
  if (!user.must_change_password) backLink.classList.remove("hidden");

  if (user.role === "doctor") {
    adminLink.remove();
    if (user.must_change_password) {
      document.getElementById("passwordPageTitle").textContent = "Cambia tu contraseña";
      document.getElementById("passwordChangeHint").textContent = `Hola, ${user.display_name}. Esta es tu primera sesión. Cambia la contraseña temporal para activar tu cuenta.`;
      doctorRequestPanel.classList.add("hidden");
      passwordChangeForm.classList.remove("hidden");
      currentPasswordInput.focus();
    } else {
      document.getElementById("passwordPageTitle").textContent = "Solicita un cambio de contraseña";
      document.getElementById("passwordChangeHint").textContent = `Hola, ${user.display_name}. Envía una solicitud al administrador; él aprobará la solicitud y establecerá tu nueva contraseña.`;
      passwordChangeForm.classList.add("hidden");
      doctorRequestPanel.classList.remove("hidden");
      loadDoctorRequest();
    }
  } else {
    doctorRequestPanel.classList.add("hidden");
    passwordChangeForm.classList.remove("hidden");
    if (!user.must_change_password) adminLink.classList.remove("hidden");
    document.getElementById("passwordChangeHint").textContent = user.must_change_password
      ? `Hola, ${user.display_name}. Define una contraseña personal para continuar.`
      : `Hola, ${user.display_name}. Puedes actualizar tu contraseña desde aquí.`;
    currentPasswordInput.focus();
  }

  // La página protegida se revela después de configurar los controles según el rol.
  document.body.classList.remove("route-pending");
}

doctorRequestForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  window.setMessage(doctorRequestMessage, "");
  doctorRequestSubmit.disabled = true;
  doctorRequestSubmit.textContent = "Enviando…";

  try {
    const data = await window.apiRequest("/auth/password-request", {
      method: "POST",
      body: JSON.stringify({ reason: doctorRequestReason.value }),
    });
    displayDoctorRequest(data.request);
    window.setMessage(doctorRequestMessage, "Solicitud enviada al administrador.", "success");
  } catch (error) {
    window.setMessage(doctorRequestMessage, error.message || "No se pudo enviar la solicitud.");
    doctorRequestSubmit.disabled = false;
    doctorRequestSubmit.textContent = "Enviar solicitud";
  }
});

passwordChangeForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  window.setMessage(passwordChangeMessage, "");
  if (newPasswordInput.value !== confirmPasswordInput.value) {
    window.setMessage(passwordChangeMessage, "Las contraseñas nuevas no coinciden.");
    return;
  }
  if (newPasswordInput.value.length < 12) {
    window.setMessage(passwordChangeMessage, "La nueva contraseña debe tener al menos 12 caracteres.");
    return;
  }

  const button = document.getElementById("passwordChangeButton");
  button.disabled = true;
  try {
    await window.apiRequest("/auth/password", {
      method: "POST",
      body: JSON.stringify({
        current_password: currentPasswordInput.value,
        new_password: newPasswordInput.value,
      }),
    });
    window.location.replace("/app");
  } catch (error) {
    window.setMessage(passwordChangeMessage, error.message || "No se pudo cambiar la contraseña.");
  } finally {
    button.disabled = false;
  }
});

initializePasswordPage();
