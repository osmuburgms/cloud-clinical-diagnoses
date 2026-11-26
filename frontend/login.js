const loginForm = document.getElementById("loginForm");
const loginMessage = document.getElementById("loginMessage");

async function redirectIfAuthenticated() {
  try {
    const { user } = await window.apiRequest("/auth/me");
    window.location.replace(user.must_change_password ? "/change-password" : "/app");
  } catch {
    document.getElementById("loginUsername").focus();
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = document.getElementById("loginButton");
  button.disabled = true;
  button.textContent = "Validando…";
  window.setMessage(loginMessage, "");

  try {
    const { user } = await window.apiRequest("/auth/login", {
      method: "POST",
      body: JSON.stringify({
        username: document.getElementById("loginUsername").value,
        password: document.getElementById("loginPassword").value,
      }),
    });
    window.location.replace(user.must_change_password ? "/change-password" : "/app");
  } catch (error) {
    window.setMessage(loginMessage, error.message || "No se pudo iniciar sesión.");
  } finally {
    button.disabled = false;
    button.textContent = "Iniciar sesión";
  }
});

redirectIfAuthenticated();
