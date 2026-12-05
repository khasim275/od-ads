(() => {
  const token = new URLSearchParams(location.search).get("token") || location.pathname.split("/").pop() || "";
  const status = document.getElementById("quote-status");
  const card = document.getElementById("quote-card");
  const formatMoney = (paise) => `Rs. ${new Intl.NumberFormat("en-IN").format(Math.round(Number(paise) || 0) / 100)}`;
  const setText = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = value == null ? "" : String(value); };
  const setStatus = (message, error = false) => { status.textContent = message; status.classList.toggle("error", error); };
  const render = (quote) => {
    setText("quote-number", quote.quote_no);
    setText("prepared-for", `Prepared for ${quote.prepared_for || "your team"}`);
    setText("valid-until", `Valid until ${quote.valid_until}`);
    setText("subtotal", formatMoney(quote.subtotal_paise)); setText("discount", formatMoney(quote.discount_paise));
    setText("gst", `${formatMoney(quote.gst_amount_paise)} (${quote.gst_percent || 0}%)`); setText("total", formatMoney(quote.total_paise)); setText("quote-terms", quote.quote_terms || "");
    const lines = document.getElementById("quote-lines");
    for (const item of quote.line_items || []) { const row = document.createElement("tr"); for (const value of [item.description, item.quantity_days, formatMoney(item.rate_paise), formatMoney(item.amount_paise)]) { const cell = document.createElement("td"); cell.textContent = String(value); row.append(cell); } lines.append(row); }
    setText("date-summary", quote.start_date && quote.end_date ? `Campaign dates: ${quote.start_date} to ${quote.end_date}` : "Campaign dates will be confirmed with OD ADS.");
    card.hidden = false;
  };
  document.getElementById("print-quote").addEventListener("click", () => window.print());
  document.getElementById("quote-response").addEventListener("submit", async (event) => {
    event.preventDefault(); const action = event.submitter?.dataset.action; if (!action) return;
    const body = Object.fromEntries(new FormData(event.currentTarget)); setStatus("Sending your response…");
    try { const response = await fetch(`/api/quotes/${encodeURIComponent(token)}/${action}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" }, body: JSON.stringify(body) }); const result = await response.json(); if (!response.ok) throw new Error(result.error || "We could not save your response."); setStatus(action === "accept" ? "Thank you. Your quote was accepted." : "Your response was recorded."); event.currentTarget.hidden = true; } catch (error) { setStatus(error.message, true); }
  });
  if (!token) { setStatus("This quote link is not valid.", true); return; }
  fetch(`/api/quotes/${encodeURIComponent(token)}`, { cache: "no-store" }).then(async (response) => { const result = await response.json(); if (!response.ok) throw new Error(result.error || "This quote link is not valid."); render(result.quote); setStatus("Review the quote details below."); }).catch((error) => setStatus(error.message, true));
})();
