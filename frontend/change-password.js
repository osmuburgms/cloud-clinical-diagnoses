const passwordChangeForm = document.getElementById("passwordChangeForm");
const passwordChangeMessage = document.getElementById("passwordChangeMessage");
const currentPasswordInput = document.getElementById("currentPassword");
const newPasswordInput = document.getElementById("newPassword");
const confirmPasswordInput = document.getElementById("confirmPassword");

async function initializePasswordPage() {
  const user = await window.requireUser();
  if (!user) return;
  document.getElementById("currentUserName").textContent = user.display_name;
  document.getElementById("currentUserRole").textContent = user.role === "admin" ? "Administrador" : "Doctor";
  document.getElementById("currentUserUsername").textContent = `@${user.username}`;
  if (!user.must_change_password) {
    document.getElementById("passwordBackLink").classList.remove("hidden");
    if (user.role === "admin") document.getElementById("passwordAdminLink").classList.remove("hidden");
  }
  document.getElementById("passwordChangeHint").textContent = user.must_change_password
    ? `Hola, ${user.display_name}. Define una contraseña personal para continuar.`
    : `Hola, ${user.display_name}. Puedes actualizar tu contraseña desde aquí.`;
  currentPasswordInput.focus();
}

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
