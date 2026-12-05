(() => {
  const message = document.getElementById("page-message");
  const show = (text, error = false) => { message.textContent = text; message.classList.toggle("error", error); };
  const request = async (url, options = {}) => { const response = await fetch(url, { ...options, headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", ...(options.headers || {}) } }); const result = await response.json().catch(() => ({})); if (!response.ok) throw new Error(result.error || "Request could not be completed."); return result; };
  document.getElementById("password-form").addEventListener("submit", async (event) => { event.preventDefault(); const password = new FormData(event.currentTarget).get("password"); try { await request("/api/admin/internal-password", { method: "POST", body: JSON.stringify({ password }) }); event.currentTarget.reset(); show("Internal password updated."); } catch (error) { show(error.message, true); } });
  document.getElementById("clear-password").addEventListener("click", async () => { try { await request("/api/admin/internal-password", { method: "DELETE", body: "{}" }); show("Internal password cleared."); } catch (error) { show(error.message, true); } });
  fetch("/api/admin/me", { cache: "no-store" }).then((response) => response.json()).then((result) => { if (result.user) document.getElementById("user-name").textContent = result.user.name || result.user.email; }).catch(() => show("Please sign in again.", true));
})();
