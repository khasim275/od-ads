(() => {
  const doNotTrack = [navigator.doNotTrack, window.doNotTrack]
    .some((value) => ["1", "yes"].includes(String(value || "").toLowerCase()));
  if (doNotTrack) return;

  function sendEvent(eventType) {
    const payload = JSON.stringify({
      page_path: window.location.pathname.slice(0, 255),
      event_type: eventType,
      referrer: document.referrer.slice(0, 2000)
    });
    const beaconBody = new Blob([payload], { type: "application/json" });

    try {
      if (navigator.sendBeacon && navigator.sendBeacon("/api/analytics/event", beaconBody)) return;
    } catch {
      // Analytics must not interrupt the customer experience.
    }

    fetch("/api/analytics/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      keepalive: true,
      body: payload
    }).catch(() => {
      // Analytics must not interrupt the customer experience.
    });
  }

  document.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest("a") : null;
    if (!link) return;

    const href = link.getAttribute("href") || "";
    if (
      href === "#contact" &&
      link.matches(".nav-cta, .button-yellow, .button-dark, .arrow-link")
    ) {
      sendEvent("cta_click");
    }
    if (link.matches("a.preview-book-button")) sendEvent("showcase_booking_click");
    if (href.toLowerCase().startsWith("tel:")) sendEvent("phone_click");
    if (/^https:\/\/wa\.me\//i.test(href)) sendEvent("whatsapp_click");
    if (href.toLowerCase().startsWith("mailto:")) sendEvent("email_click");
  });

  document.addEventListener("odads:form-submit-success", () => {
    sendEvent("form_submit_success");
  });

  sendEvent("page_view");
})();
