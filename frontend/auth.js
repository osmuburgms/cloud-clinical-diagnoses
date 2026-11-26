(() => {
const API_PREFIX = "/api";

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
    if (
      response.status === 401
      && path !== "/auth/login"
      && path !== "/auth/logout"
      && path !== "/auth/me"
    ) {
      window.location.replace("/login");
    }
    throw new Error(body.error || `Error HTTP ${response.status}`);
  }
  return body;
}

function setMessage(element, message = "", type = "error") {
  if (!element) return;
  element.textContent = message;
  element.classList.remove("is-error", "is-success", "is-info");
  if (!message) {
    element.classList.add("hidden");
    return;
  }
  element.classList.remove("hidden");
  const messageType = ["success", "info"].includes(type) ? `is-${type}` : "is-error";
  element.classList.add(messageType);
}

async function requireUser({ admin = false } = {}) {
  let user;
  try {
    ({ user } = await apiRequest("/auth/me"));
  } catch {
    window.location.replace("/login");
    return null;
  }

  if (user.must_change_password && window.location.pathname !== "/change-password") {
    window.location.replace("/change-password");
    return null;
  }

  if (admin && user.role !== "admin") {
    window.location.replace("/app");
    return null;
  }

  return user;
}

async function logout() {
  const buttons = [...document.querySelectorAll("[data-logout]")];
  const labels = buttons.map((button) => button.textContent);
  buttons.forEach((button) => {
    button.disabled = true;
    button.textContent = "Cerrando sesión…";
  });

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(`${API_PREFIX}/auth/logout`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    window.location.replace("/login");
  } catch {
    buttons.forEach((button, index) => {
      button.disabled = false;
      button.textContent = labels[index];
    });
    window.alert("No se pudo cerrar la sesión. Comprueba que el servicio esté disponible e inténtalo de nuevo.");
  } finally {
    window.clearTimeout(timeout);
  }
}

window.apiRequest = apiRequest;
window.setMessage = setMessage;
window.requireUser = requireUser;
window.logout = logout;

document.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest("[data-logout]")) {
    event.preventDefault();
    logout();
  }
});
})();
