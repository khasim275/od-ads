(() => {
  window.__odadsInquiryClientLoaded = true;
  const form = document.getElementById("inquiry-form");
  if (!form) return;

  const statusLine = document.getElementById("inquiry-form-status");
  const toast = document.getElementById("toast");
  const bookingFlagKey = "odads-showcase-booking";
  const bookingIdKey = "odads-showcase-submission-id";
  const submissionKey = "odads-inquiry-submission-id";
  let toastTimer;
  let sessionStorageAvailable = true;
  let hasShowcaseBooking = readSessionValue(bookingFlagKey) === "1";

  function readSessionValue(key) {
    try {
      return window.sessionStorage.getItem(key);
    } catch (error) {
      sessionStorageAvailable = false;
      console.warn("Session storage is unavailable; this session's booking state will remain on this page.", error);
      return null;
    }
  }

  function writeSessionValue(key, value) {
    if (!sessionStorageAvailable) return;
    try {
      window.sessionStorage.setItem(key, value);
    } catch (error) {
      sessionStorageAvailable = false;
      console.warn("Session storage is unavailable; this session's booking state will remain on this page.", error);
    }
  }

  function removeSessionValue(key) {
    if (!sessionStorageAvailable) return;
    try {
      window.sessionStorage.removeItem(key);
    } catch (error) {
      sessionStorageAvailable = false;
      console.warn("Session storage is unavailable; this session's booking state will remain on this page.", error);
    }
  }

  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 4200);
  }

  function submissionId() {
    let value = readSessionValue(submissionKey);
    if (!value) {
      value = typeof crypto?.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      writeSessionValue(submissionKey, value);
    }
    return value;
  }

  function showWhatsAppFallback(fields) {
    setStatus("We couldn't send your request. Your details are still here.");
    form.querySelector("[data-fallback-actions]")?.remove();
    const actions = document.createElement("div");
    actions.dataset.fallbackActions = "true";
    actions.className = "form-fallback-actions";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "button button-outline";
    retry.textContent = "Try again";
    retry.addEventListener("click", () => form.requestSubmit());
    const whatsapp = document.createElement("a");
    whatsapp.className = "button button-primary";
    whatsapp.target = "_blank";
    whatsapp.rel = "noopener noreferrer";
    whatsapp.textContent = "Send on WhatsApp instead";
    whatsapp.href = `https://wa.me/918247447276?text=${encodeURIComponent(`Hi OD ADS, my name is ${fields.name}. Phone: ${fields.phone || "not provided"}. I am interested in ${fields.service || "outdoor advertising"} in ${fields.message || "my area"}.`)}`;
    actions.append(retry, whatsapp);
    statusLine?.parentElement?.append(actions);
  }

  function setStatus(message) {
    if (statusLine) statusLine.textContent = message;
  }

  const honeypot = document.createElement("input");
  honeypot.type = "text";
  honeypot.name = "website_url";
  honeypot.autocomplete = "off";
  honeypot.tabIndex = -1;
  honeypot.setAttribute("aria-hidden", "true");
  honeypot.style.cssText = "position:absolute;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden;";

  const startedAt = document.createElement("input");
  startedAt.type = "hidden";
  startedAt.name = "form_started_at";
  startedAt.value = String(Date.now());
  startedAt.defaultValue = startedAt.value;
  form.append(honeypot, startedAt);

  function inquiryFields(formData) {
    return {
      name: String(formData.get("name") || "").trim(),
      business: String(formData.get("business") || "").trim(),
      email: String(formData.get("email") || "").trim(),
      phone: String(formData.get("phone") || "").trim(),
      service: String(formData.get("service") || "").trim(),
      message: String(formData.get("message") || "").trim()
    };
  }

  function openMailFallback(fields) {
    const subject = `OD ADS campaign inquiry: ${fields.business || fields.name}`;
    const body = [
      `Name: ${fields.name}`,
      `Business: ${fields.business}`,
      `Email: ${fields.email}`,
      `Phone: ${fields.phone || "Not provided"}`,
      `Service: ${fields.service}`,
      "",
      "Campaign details:",
      fields.message || "Not provided"
    ].join("\n");
    const mailto = `mailto:we.odads@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    window.location.href = mailto;
    setStatus("The website could not send your inquiry. Opening your email app as a fallback.");
    showToast("Your email app is opening with your inquiry details.");
  }

  function clearBookingState() {
    hasShowcaseBooking = false;
    removeSessionValue(bookingFlagKey);
    removeSessionValue(bookingIdKey);
  }

  async function submitInquiry(fields) {
    const payload = {
      ...fields,
      submission_id: submissionId(),
      source: hasShowcaseBooking ? "showcase_booking" : "website_form",
      referrer: document.referrer,
      website_url: honeypot.value,
      form_started_at: Number(startedAt.value)
    };

    let response;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    try {
      response = await fetch("/api/inquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        signal: controller.signal,
        body: JSON.stringify(payload)
      });
    } catch (error) {
      console.warn("OD ADS inquiry API is unavailable.", error.name || "REQUEST_FAILED");
      showWhatsAppFallback(fields);
      return;
    } finally {
      window.clearTimeout(timeout);
    }

    let result = {};
    try {
      const body = await response.json();
      if (body && typeof body === "object") result = body;
    } catch {
      result = {};
    }

    if (response.status === 429) {
      const message = "Please wait a moment and try again.";
      setStatus(message);
      showToast(message);
      return;
    }

    if (response.status === 400) {
      const message = result.error || "Please check your inquiry and try again.";
      setStatus(message);
      showToast(message);
      return;
    }

    if (response.status >= 500) {
      showWhatsAppFallback(fields);
      return;
    }

    if (!response.ok || result.ok !== true) {
      const message = result.error || "Your inquiry could not be submitted. Please try again.";
      setStatus(message);
      showToast(message);
      return;
    }

    form.reset();
    startedAt.value = String(Date.now());
    startedAt.defaultValue = startedAt.value;
    clearBookingState();
    removeSessionValue(submissionKey);
    setStatus("Your inquiry has been received. OD ADS will be in touch soon.");
    showToast("Thanks! Your inquiry has been sent to OD ADS.");
    document.dispatchEvent(new Event("odads:form-submit-success"));
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();

    const submitButton = form.querySelector(".form-submit");
    if (!submitButton || submitButton.disabled || !form.reportValidity()) return;

    const originalButtonText = submitButton.firstChild.textContent;
    const fields = inquiryFields(new FormData(form));
    submitButton.disabled = true;
    submitButton.firstChild.textContent = "Sending inquiry ";
    setStatus("Sending your inquiry securely…");

    void submitInquiry(fields)
      .catch((error) => {
        console.error("OD ADS inquiry submission failed.", error);
        setStatus("Your inquiry could not be submitted. Please try again.");
        showToast("Your inquiry could not be submitted. Please try again.");
      })
      .finally(() => {
        submitButton.disabled = false;
        submitButton.firstChild.textContent = originalButtonText;
      });
  }, true);

  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element
      ? event.target.closest("a.preview-book-button")
      : null;
    if (!target) return;

    hasShowcaseBooking = true;
    writeSessionValue(bookingFlagKey, "1");

    const selectedFormat = document.querySelector(
      '[data-showcase-select][aria-pressed="true"]'
    )?.dataset.showcaseSelect;
    const color = document.getElementById("showcase-color-hex")?.value.trim() || "";
    if (!selectedFormat || !/^#[\da-f]{6}$/i.test(color)) {
      console.warn("Showcase details were not saved because the format or brand color is invalid.");
      return;
    }

    const businessInput = form.elements.namedItem("business");
    const payload = {
      business_name: businessInput instanceof HTMLInputElement ? businessInput.value.trim() : "",
      headline: document.getElementById("showcase-headline-input")?.value.trim() || "",
      offer_text: document.getElementById("showcase-offer-input")?.value.trim() || "",
      phone_number: document.getElementById("showcase-phone-input")?.value.trim() || "",
      brand_color: color,
      ad_format: selectedFormat
    };

    void fetch("/api/showcase-submission", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      keepalive: true,
      body: JSON.stringify(payload)
    })
      .then(async (response) => {
        if (!response.ok) {
          console.warn(`Showcase details were not saved (HTTP ${response.status}).`);
          return;
        }
        const result = await response.json();
        if (result && typeof result === "object" && result.ok === true && Number.isSafeInteger(result.id)) {
          writeSessionValue(bookingIdKey, String(result.id));
        } else {
          console.warn("Showcase submission returned an invalid response.");
        }
      })
      .catch(() => {
        console.warn("Showcase details could not be saved.");
      });
  });
})();
