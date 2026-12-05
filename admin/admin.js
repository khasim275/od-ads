const pageName = document.body.dataset.page;
const pageMessage = document.getElementById("page-message");
const charts = new Map();
let currentAdmin = null;

const inquiryStatuses = ["new", "contacted", "quoted", "won", "closed"];
const inquirySources = [
  ["website_form", "Website form"],
  ["showcase_booking", "Showcase booking"],
  ["google", "Google"],
  ["whatsapp", "WhatsApp"],
  ["direct_call", "Direct call"],
  ["referral", "Referral"],
  ["other", "Other"]
];
const eventLabels = {
  created: "Inquiry received",
  status_change: "Status changed",
  assigned: "Assignment changed",
  call_made: "Call made",
  whatsapp_sent: "WhatsApp sent",
  meeting_scheduled: "Meeting scheduled",
  quotation_sent: "Quotation sent",
  customer_interested: "Customer interested",
  campaign_started: "Campaign started",
  campaign_completed: "Campaign completed",
  customer_not_interested: "Customer not interested",
  note: "Note"
};
const chartColors = ["#e0ad00", "#2e6a4e", "#6f8ca6", "#a63c30", "#8071a7", "#d78243"];

function node(tag, className = "", text = "") {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== null && text !== undefined) element.textContent = String(text);
  return element;
}

function showMessage(message, isError = false) {
  if (!pageMessage) return;
  pageMessage.textContent = message || "";
  pageMessage.classList.toggle("is-error", Boolean(isError));
  pageMessage.classList.toggle("is-success", Boolean(message) && !isError);
}

async function request(url, options = {}) {
  const method = options.method || "GET";
  const headers = { Accept: "application/json", ...(options.headers || {}) };
  const fetchOptions = {
    method,
    headers,
    credentials: "same-origin",
    keepalive: options.keepalive === true
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    fetchOptions.body = JSON.stringify(options.body);
  }
  if (method !== "GET") headers["X-Requested-With"] = "XMLHttpRequest";

  let response;
  try {
    response = await fetch(url, fetchOptions);
  } catch {
    throw new Error("The server could not be reached. Check that OD ADS is running.");
  }
  let data = null;
  if (response.status !== 204) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const error = new Error(data?.error || `Request failed (${response.status}).`);
    error.status = response.status;
    if (response.status === 401 && pageName !== "login") {
      window.location.replace("/admin/login");
    }
    throw error;
  }
  return data;
}

function formatDate(value, dateOnly = false) {
  if (!value) return "Not set";
  const date = dateOnly && /^\d{4}-\d{2}-\d{2}$/.test(String(value))
    ? new Date(`${value}T00:00:00Z`)
    : new Date(value);
  if (Number.isNaN(date.getTime())) return "Not set";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    ...(dateOnly ? {} : { timeStyle: "short" }),
    timeZone: dateOnly ? "UTC" : "Asia/Kolkata"
  }).format(date);
}

function titleCase(value) {
  return String(value || "")
    .replaceAll("_", " ")
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function makeBadge(value, prefix = "status") {
  return node("span", `badge ${prefix}-${String(value || "").replace(/[^a-z0-9-]/gi, "")}`, titleCase(value) || "Not set");
}

function makeButton(text, className = "button button-outline", type = "button") {
  const button = node("button", className, text);
  button.type = type;
  return button;
}

function makeLink(text, href, className = "") {
  const anchor = node("a", className, text);
  anchor.href = href;
  return anchor;
}

function makeEmpty(text) {
  return node("div", "empty-state", text);
}

function makeMetric(label, value, note = "") {
  const card = node("article", "metric-card");
  card.append(node("span", "metric-label", label), node("strong", "metric-value", value));
  if (note) card.append(node("span", "metric-note", note));
  return card;
}

function appendDetail(container, label, value, link) {
  const row = node("div", "detail-row");
  row.append(node("dt", "", label));
  const valueNode = node("dd");
  if (link) {
    const anchor = makeLink(value || "Not provided", link);
    valueNode.append(anchor);
  } else {
    valueNode.textContent = value == null || value === "" ? "Not provided" : String(value);
  }
  row.append(valueNode);
  container.append(row);
}

function normalizeCustomerPhone(value) {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 10) return { tel: `tel:+91${digits}`, whatsapp: `https://wa.me/91${digits}` };
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
    return { tel: `tel:+91${digits}`, whatsapp: `https://wa.me/91${digits}` };
  }
  if (digits.length === 12 && digits.startsWith("91")) {
    return { tel: `tel:+${digits}`, whatsapp: `https://wa.me/${digits}` };
  }
  return { tel: "", whatsapp: "" };
}

function logContactEvent(inquiryId, eventType) {
  void request(`/api/admin/inquiries/${encodeURIComponent(inquiryId)}/events`, {
    method: "POST",
    keepalive: true,
    body: { event_type: eventType, event_note: "Logged from a customer quick-contact action." }
  }).catch((error) => showMessage(`Contact opened, but activity could not be logged: ${error.message}`, true));
}

function addContactActions(container, record, inquiryId = record.id) {
  const links = normalizeCustomerPhone(record.phone);
  if (links.tel) {
    const call = makeLink("Call customer", links.tel, "quick-link");
    call.addEventListener("click", () => logContactEvent(inquiryId, "call_made"));
    container.append(call);
  }
  const whatsappUrl = record.whatsapp_url || links.whatsapp;
  if (whatsappUrl) {
    const whatsapp = makeLink("WhatsApp customer", whatsappUrl, "quick-link");
    whatsapp.target = "_blank";
    whatsapp.rel = "noopener noreferrer";
    whatsapp.addEventListener("click", () => logContactEvent(inquiryId, "whatsapp_sent"));
    container.append(whatsapp);
  }
  if (!links.tel && !whatsappUrl) container.append(node("span", "muted", "No customer phone provided"));
}

function addInquiryActionsToCell(cell, inquiry) {
  const actions = node("div", "table-actions");
  addContactActions(actions, inquiry);
  cell.append(actions);
}

function eventDate(event) {
  return event.created_at || event.event_date;
}

function renderTimeline(container, events) {
  container.replaceChildren();
  if (!events.length) {
    container.append(node("li", "muted", "No activity has been logged yet."));
    return;
  }
  for (const event of events) {
    const item = node("li", "timeline-item");
    const heading = node("div", "timeline-heading");
    heading.append(node("strong", "", eventLabels[event.event_type] || titleCase(event.event_type)));
    heading.append(node("time", "", formatDate(eventDate(event))));
    item.append(heading);
    if (event.event_note) item.append(node("p", "", event.event_note));
    if (event.created_by_name) item.append(node("span", "muted", `By ${event.created_by_name}`));
    container.append(item);
  }
}

function fillSelect(select, options, selected, includeEmpty = false) {
  select.replaceChildren();
  if (includeEmpty) select.append(new Option("Unassigned", ""));
  for (const option of options) {
    const [value, label] = Array.isArray(option) ? option : [option.id, `${option.name} (${option.role})`];
    const element = new Option(label, value);
    select.append(element);
  }
  if (selected !== undefined && selected !== null) select.value = String(selected);
}

function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function addFormCell(row, text, tagName = "td") {
  const cell = node(tagName, "", text == null ? "" : text);
  row.append(cell);
  return cell;
}

async function startLogin() {
  const form = document.getElementById("login-form");
  const googleLink = document.getElementById("google-login");
  if (googleLink) {
    try {
      const status = await request("/api/admin/google/status");
      googleLink.hidden = status.google_oauth_enabled !== true;
    } catch {
      googleLink.hidden = true;
    }
  }
  try {
    await request("/api/admin/me");
    window.location.replace("/admin/dashboard");
    return;
  } catch (error) {
    if (error.status !== 401) showMessage(error.message, true);
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    const credentials = formValues(form);
    try {
      await request("/api/admin/login", { method: "POST", body: credentials });
      window.location.replace("/admin/dashboard");
    } catch (error) {
      showMessage(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
}

function initializeShared(admin) {
  currentAdmin = admin;
  const name = admin.name || admin.email;
  for (const id of ["user-name", "sidebar-user"]) {
    const element = document.getElementById(id);
    if (element) element.textContent = name;
  }
  for (const id of ["user-role", "sidebar-role"]) {
    const element = document.getElementById(id);
    if (element) element.textContent = titleCase(admin.role);
  }
  if (admin.role === "admin") {
    document.querySelectorAll("[data-admin-only]").forEach((element) => { element.hidden = false; });
  }
  document.querySelectorAll("[data-logout]").forEach((button) => {
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await request("/api/admin/logout", { method: "POST", body: {} });
        window.location.replace("/admin/login");
      } catch (error) {
        showMessage(error.message, true);
      } finally {
        button.disabled = false;
      }
    });
  });
  const menuToggle = document.querySelector("[data-menu-toggle]");
  const sidebar = document.getElementById("sidebar");
  if (menuToggle && sidebar) {
    menuToggle.addEventListener("click", () => {
      const open = sidebar.classList.toggle("is-open");
      menuToggle.setAttribute("aria-expanded", String(open));
    });
  }
}

async function initializeAuthenticatedPage() {
  try {
    const result = await request("/api/admin/me");
    currentAdmin = result.user;
    initializeShared(currentAdmin);
    if (pageName === "users" && currentAdmin.role !== "admin") {
      window.location.replace("/admin/dashboard");
      return;
    }
    const loaders = {
      dashboard: loadDashboard,
      inquiries: initializeInquiries,
      "inquiry-detail": initializeInquiryDetail,
      campaigns: initializeCampaigns,
      "campaign-detail": initializeCampaignDetail,
      analytics: loadAnalytics,
      users: initializeUsers
    };
    const loader = loaders[pageName];
    if (loader) await loader();
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function loadDashboard() {
  const metrics = document.getElementById("dashboard-metrics");
  const recent = document.getElementById("recent-inquiries");
  const followupList = document.getElementById("dashboard-followups");
  try {
    const [summaryResult, inquiryResult, followupResult] = await Promise.all([
      request("/api/admin/analytics/summary"),
      request("/api/admin/inquiries?page=1&limit=6&sort=created_at&direction=desc"),
      request("/api/admin/followups")
    ]);
    const summary = summaryResult.summary;
    metrics.replaceChildren(
      makeMetric("Total inquiries", summary.total),
      makeMetric("New", summary.new),
      makeMetric("Contacted", summary.contacted),
      makeMetric("Quoted", summary.quoted),
      makeMetric("Won", summary.won),
      makeMetric("Closed", summary.closed),
      makeMetric("Conversion rate", `${summary.conversion_rate}%`, "Won / all inquiries")
    );
    recent.replaceChildren();
    if (!inquiryResult.inquiries.length) recent.append(makeEmpty("No inquiries have been received yet."));
    for (const inquiry of inquiryResult.inquiries) {
      const item = node("article", "list-card");
      const heading = node("div", "list-card-heading");
      heading.append(makeLink(inquiry.business || inquiry.name, `/admin/inquiries/${inquiry.id}`));
      heading.append(makeBadge(inquiry.status));
      item.append(heading);
      item.append(node("p", "muted", `${inquiry.name} · ${titleCase(inquiry.source)} · ${formatDate(inquiry.created_at)}`));
      item.append(node("p", "list-description", inquiry.service));
      recent.append(item);
    }
    followupList.replaceChildren();
    if (!followupResult.followups.length) followupList.append(makeEmpty("No open follow-ups right now."));
    for (const followup of followupResult.followups.slice(0, 8)) {
      const item = node("article", `followup-card ${followup.attention_level}`);
      const heading = node("div", "list-card-heading");
      heading.append(makeLink(followup.business || followup.name, `/admin/inquiries/${followup.id}`));
      heading.append(makeBadge(followup.attention_level, "attention"));
      item.append(heading);
      item.append(node("p", "muted", `${followup.name} · ${followup.days_since_last_activity} days since activity`));
      const actions = node("div", "table-actions");
      addContactActions(actions, followup);
      item.append(actions);
      followupList.append(item);
    }
  } catch (error) {
    metrics.replaceChildren(makeEmpty("Could not load inquiry totals."));
    recent.replaceChildren(makeEmpty("Could not load recent inquiries."));
    followupList.replaceChildren(makeEmpty("Could not load follow-ups."));
    showMessage(error.message, true);
  }
}

let inquiryPage = 1;
let inquiryPageCount = 1;

function inquiryFilterParams(page) {
  const form = document.getElementById("inquiry-filters");
  const values = formValues(form);
  const params = new URLSearchParams({ page: String(page), limit: "25", sort: "created_at", direction: "desc" });
  for (const key of ["q", "status", "source", "from", "to"]) {
    if (values[key]) params.set(key, values[key]);
  }
  return params;
}

async function loadInquiries(page = 1) {
  const tbody = document.getElementById("inquiries-table-body");
  tbody.replaceChildren();
  const loading = node("td", "", "Loading inquiries…");
  loading.colSpan = 7;
  const loadingRow = node("tr");
  loadingRow.append(loading);
  tbody.append(loadingRow);
  try {
    const params = inquiryFilterParams(page);
    const result = await request(`/api/admin/inquiries?${params.toString()}`);
    inquiryPage = result.pagination.page;
    inquiryPageCount = Math.max(result.pagination.total_pages, 1);
    tbody.replaceChildren();
    if (!result.inquiries.length) {
      const row = node("tr");
      const cell = node("td", "table-empty", "No inquiries match these filters.");
      cell.colSpan = 7;
      row.append(cell);
      tbody.append(row);
    }
    for (const inquiry of result.inquiries) {
      const row = node("tr");
      const customer = node("td");
      const nameLink = makeLink(inquiry.name, `/admin/inquiries/${inquiry.id}`, "table-primary-link");
      customer.append(nameLink, node("span", "table-secondary", inquiry.business));
      row.append(customer);
      addFormCell(row, inquiry.service);
      const status = node("td");
      status.append(makeBadge(inquiry.status));
      row.append(status);
      addFormCell(row, titleCase(inquiry.source));
      addFormCell(row, inquiry.assigned_to_name || "Unassigned");
      addFormCell(row, formatDate(inquiry.created_at));
      const actions = node("td");
      addInquiryActionsToCell(actions, inquiry);
      row.append(actions);
      tbody.append(row);
    }
    document.getElementById("page-info").textContent =
      `Page ${inquiryPage} of ${inquiryPageCount} · ${result.pagination.total} inquiries`;
    document.getElementById("previous-page").disabled = inquiryPage <= 1;
    document.getElementById("next-page").disabled = inquiryPage >= inquiryPageCount;
  } catch (error) {
    tbody.replaceChildren();
    const row = node("tr");
    const cell = node("td", "table-empty", error.message);
    cell.colSpan = 7;
    row.append(cell);
    tbody.append(row);
    showMessage(error.message, true);
  }
}

async function downloadFile(url, filename, contentType) {
  let response;
  try {
    response = await fetch(url, { credentials: "same-origin", headers: { Accept: contentType } });
  } catch {
    throw new Error("The server could not be reached.");
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    if (response.status === 401) window.location.replace("/admin/login");
    throw new Error(data?.error || `Download failed (${response.status}).`);
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = node("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}

async function initializeInquiries() {
  const filters = document.getElementById("inquiry-filters");
  filters.addEventListener("submit", (event) => {
    event.preventDefault();
    void loadInquiries(1);
  });
  document.getElementById("previous-page").addEventListener("click", () => {
    if (inquiryPage > 1) void loadInquiries(inquiryPage - 1);
  });
  document.getElementById("next-page").addEventListener("click", () => {
    if (inquiryPage < inquiryPageCount) void loadInquiries(inquiryPage + 1);
  });
  const exportButton = document.getElementById("export-inquiries");
  if (currentAdmin.role === "admin") {
    exportButton.hidden = false;
    exportButton.addEventListener("click", async () => {
      exportButton.disabled = true;
      try {
        await downloadFile(
          `/api/admin/inquiries/export?${inquiryFilterParams(1).toString()}`,
          "odads-inquiries.csv",
          "text/csv"
        );
        showMessage("Inquiry CSV downloaded.");
      } catch (error) {
        showMessage(error.message, true);
      } finally {
        exportButton.disabled = false;
      }
    });
  }
  await loadInquiries();
}

const dateFields = ["start_date", "end_date"];

function getInquiryId() {
  const id = Number(window.location.pathname.split("/").filter(Boolean).pop());
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function initializeInquiryDetail() {
  const inquiryId = getInquiryId();
  if (!inquiryId) {
    showMessage("This inquiry address is not valid.", true);
    return;
  }
  const [detail, assigneeResult] = await Promise.all([
    request(`/api/admin/inquiries/${inquiryId}`),
    request("/api/admin/assignees")
  ]);
  const inquiry = detail.inquiry;
  document.title = `${inquiry.name} | OD ADS Campaign Desk`;
  document.getElementById("inquiry-title").textContent = inquiry.business || inquiry.name;
  document.getElementById("inquiry-subtitle").textContent =
    `Inquiry #${inquiry.id} · Received ${formatDate(inquiry.created_at)}`;
  const overview = document.getElementById("inquiry-overview");
  overview.replaceChildren();
  appendDetail(overview, "Customer", inquiry.name);
  appendDetail(overview, "Business", inquiry.business);
  appendDetail(overview, "Email", inquiry.email, `mailto:${inquiry.email}`);
  const phone = normalizeCustomerPhone(inquiry.phone);
  appendDetail(overview, "Phone", inquiry.phone, phone.tel || null);
  appendDetail(overview, "Service requested", inquiry.service);
  appendDetail(overview, "Status", titleCase(inquiry.status));
  appendDetail(overview, "Source", titleCase(inquiry.source));
  appendDetail(overview, "Referrer", inquiry.referrer);
  appendDetail(overview, "UTM source / medium / campaign",
    [inquiry.utm_source, inquiry.utm_medium, inquiry.utm_campaign].filter(Boolean).join(" / "));
  appendDetail(overview, "How they heard about OD ADS", inquiry.heard_about);
  appendDetail(overview, "Message", inquiry.message);
  appendDetail(overview, "First contacted", formatDate(inquiry.first_contacted_at));
  appendDetail(overview, "Closed reason", inquiry.closed_reason ? titleCase(inquiry.closed_reason) : "");
  appendDetail(overview, "Closed note", inquiry.closed_note);
  appendDetail(overview, "Last activity", formatDate(inquiry.last_activity_at));
  appendDetail(overview, "Updated", formatDate(inquiry.updated_at));
  addContactActions(document.getElementById("inquiry-contact-actions"), inquiry);

  const editForm = document.getElementById("inquiry-edit-form");
  editForm.elements.namedItem("status").value = inquiry.status;
  editForm.elements.namedItem("source").value = inquiry.source;
  const assignmentSelect = editForm.elements.namedItem("assigned_to");
  fillSelect(assignmentSelect, assigneeResult.assignees.map((user) => [user.id, `${user.name} (${titleCase(user.role)})`]), inquiry.assigned_to, true);
  renderTimeline(document.getElementById("inquiry-timeline"), detail.events);

  const linkedCampaign = document.getElementById("linked-campaign");
  const conversionForm = document.getElementById("campaign-conversion-form");
  if (detail.campaign_lead) {
    linkedCampaign.append(makeLink(
      `Campaign lead #${detail.campaign_lead.id} · ${titleCase(detail.campaign_lead.status)}`,
      `/admin/campaigns/${detail.campaign_lead.id}`,
      "linked-campaign-link"
    ));
    conversionForm.hidden = true;
  }

  editForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = editForm.querySelector('button[type="submit"]');
    button.disabled = true;
    const assigned = assignmentSelect.value;
    try {
      await request(`/api/admin/inquiries/${inquiryId}`, {
        method: "PATCH",
        body: {
          status: editForm.elements.namedItem("status").value,
          source: editForm.elements.namedItem("source").value,
          assigned_to: assigned ? Number(assigned) : null,
          notes: editForm.elements.namedItem("notes").value.trim()
        }
      });
      showMessage("Inquiry updated and activity saved.");
      window.location.reload();
    } catch (error) {
      showMessage(error.message, true);
    } finally {
      button.disabled = false;
    }
  });

  const eventForm = document.getElementById("inquiry-event-form");
  eventForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = eventForm.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await request(`/api/admin/inquiries/${inquiryId}/events`, {
        method: "POST",
        body: {
          event_type: eventForm.elements.namedItem("event_type").value,
          event_note: eventForm.elements.namedItem("event_note").value.trim()
        }
      });
      showMessage("Follow-up activity saved.");
      window.location.reload();
    } catch (error) {
      showMessage(error.message, true);
    } finally {
      button.disabled = false;
    }
  });

  conversionForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = conversionForm.querySelector('button[type="submit"]');
    button.disabled = true;
    const values = formValues(conversionForm);
    const payload = {
      inquiry_id: inquiryId,
      campaign_type: values.campaign_type.trim(),
      location: values.location.trim(),
      budget: values.budget.trim(),
      start_date: values.start_date || null,
      end_date: values.end_date || null,
      notes: values.notes.trim(),
      mark_inquiry_won: conversionForm.elements.namedItem("mark_inquiry_won").checked
    };
    try {
      const result = await request("/api/admin/campaign-leads", { method: "POST", body: payload });
      window.location.assign(`/admin/campaigns/${result.campaign_lead.id}`);
    } catch (error) {
      showMessage(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
}

let campaignPage = 1;
let campaignPageCount = 1;

async function loadCampaigns(page = 1) {
  const list = document.getElementById("campaign-list");
  list.replaceChildren(makeEmpty("Loading campaigns…"));
  const values = formValues(document.getElementById("campaign-filters"));
  const params = new URLSearchParams({ page: String(page), limit: "24", sort: "created_at", direction: "desc" });
  if (values.status) params.set("status", values.status);
  if (values.q) params.set("q", values.q);
  try {
    const result = await request(`/api/admin/campaign-leads?${params.toString()}`);
    campaignPage = result.pagination.page;
    campaignPageCount = Math.max(result.pagination.total_pages, 1);
    list.replaceChildren();
    if (!result.campaign_leads.length) list.append(makeEmpty("No campaigns match these filters."));
    for (const campaign of result.campaign_leads) {
      const card = node("article", "content-card campaign-list-card");
      const heading = node("div", "list-card-heading");
      heading.append(makeLink(campaign.business_name, `/admin/campaigns/${campaign.id}`, "table-primary-link"));
      heading.append(makeBadge(campaign.status));
      card.append(heading);
      card.append(node("p", "muted", `${campaign.campaign_type || "Campaign"} · ${campaign.location || "Location not set"}`));
      const details = node("div", "campaign-summary");
      details.append(node("span", "", `Budget: ${campaign.budget || "Not set"}`));
      details.append(node("span", "", `Dates: ${formatDate(campaign.start_date, true)} – ${formatDate(campaign.end_date, true)}`));
      details.append(node("span", "", `Assigned: ${campaign.assigned_to_name || "Unassigned"}`));
      card.append(details);
      card.append(makeLink("Open campaign →", `/admin/campaigns/${campaign.id}`, "text-link"));
      list.append(card);
    }
    document.getElementById("page-info").textContent =
      `Page ${campaignPage} of ${campaignPageCount} · ${result.pagination.total} campaigns`;
    document.getElementById("previous-page").disabled = campaignPage <= 1;
    document.getElementById("next-page").disabled = campaignPage >= campaignPageCount;
  } catch (error) {
    list.replaceChildren(makeEmpty(error.message));
    showMessage(error.message, true);
  }
}

async function initializeCampaigns() {
  document.getElementById("campaign-filters").addEventListener("submit", (event) => {
    event.preventDefault();
    void loadCampaigns(1);
  });
  document.getElementById("previous-page").addEventListener("click", () => {
    if (campaignPage > 1) void loadCampaigns(campaignPage - 1);
  });
  document.getElementById("next-page").addEventListener("click", () => {
    if (campaignPage < campaignPageCount) void loadCampaigns(campaignPage + 1);
  });
  await loadCampaigns();
}

async function initializeCampaignDetail() {
  const campaignId = getInquiryId();
  if (!campaignId) {
    showMessage("This campaign address is not valid.", true);
    return;
  }
  const [detail, assigneeResult] = await Promise.all([
    request(`/api/admin/campaign-leads/${campaignId}`),
    request("/api/admin/assignees")
  ]);
  const campaign = detail.campaign_lead;
  document.title = `${campaign.business_name} | OD ADS Campaign Desk`;
  document.getElementById("campaign-title").textContent = campaign.business_name;
  document.getElementById("campaign-subtitle").textContent =
    `Campaign #${campaign.id} · Created ${formatDate(campaign.created_at)}`;
  const form = document.getElementById("campaign-edit-form");
  for (const name of ["business_name", "campaign_type", "location", "budget", "final_amount", "notes"]) {
    form.elements.namedItem(name).value = campaign[name] ?? "";
  }
  for (const name of dateFields) form.elements.namedItem(name).value = campaign[name] ? String(campaign[name]).slice(0, 10) : "";
  form.elements.namedItem("status").value = campaign.status;
  fillSelect(
    form.elements.namedItem("assigned_to"),
    assigneeResult.assignees.map((user) => [user.id, `${user.name} (${titleCase(user.role)})`]),
    campaign.assigned_to,
    true
  );
  if (detail.inquiry) {
    const linked = document.getElementById("linked-inquiry");
    linked.append(node("span", "eyebrow", "LINKED CUSTOMER INQUIRY"));
    linked.append(makeLink(
      `${detail.inquiry.name} · ${detail.inquiry.business}`,
      `/admin/inquiries/${detail.inquiry.id}`,
      "linked-campaign-link"
    ));
  }
  renderTimeline(document.getElementById("campaign-timeline"), detail.events);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const assigned = form.elements.namedItem("assigned_to").value;
      const finalAmount = form.elements.namedItem("final_amount").value;
      await request(`/api/admin/campaign-leads/${campaignId}`, {
        method: "PATCH",
        body: {
          business_name: form.elements.namedItem("business_name").value.trim(),
          campaign_type: form.elements.namedItem("campaign_type").value.trim(),
          location: form.elements.namedItem("location").value.trim(),
          budget: form.elements.namedItem("budget").value.trim(),
          final_amount: finalAmount ? Number(finalAmount) : null,
          start_date: form.elements.namedItem("start_date").value || null,
          end_date: form.elements.namedItem("end_date").value || null,
          status: form.elements.namedItem("status").value,
          assigned_to: assigned ? Number(assigned) : null,
          notes: form.elements.namedItem("notes").value.trim()
        }
      });
      showMessage("Campaign updated.");
      window.location.reload();
    } catch (error) {
      showMessage(error.message, true);
    } finally {
      button.disabled = false;
    }
  });

  const eventForm = document.getElementById("campaign-event-form");
  eventForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = eventForm.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await request(`/api/admin/campaign-leads/${campaignId}/events`, {
        method: "POST",
        body: {
          event_type: eventForm.elements.namedItem("event_type").value,
          event_note: eventForm.elements.namedItem("event_note").value.trim()
        }
      });
      showMessage("Campaign activity saved.");
      window.location.reload();
    } catch (error) {
      showMessage(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
}

function drawChart(id, config) {
  const canvas = document.getElementById(id);
  if (!canvas || typeof Chart === "undefined") return;
  charts.get(id)?.destroy();
  const chart = new Chart(canvas, {
    ...config,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      ...config.options
    }
  });
  charts.set(id, chart);
}

async function loadAnalytics() {
  const metrics = document.getElementById("analytics-metrics");
  const siteMetrics = document.getElementById("site-metrics");
  try {
    const [summary, timeseries, services, sources, campaigns, locations, site] = await Promise.all([
      request("/api/admin/analytics/summary"),
      request("/api/admin/analytics/timeseries"),
      request("/api/admin/analytics/services"),
      request("/api/admin/analytics/sources"),
      request("/api/admin/analytics/campaigns"),
      request("/api/admin/analytics/locations"),
      request("/api/admin/analytics/site")
    ]);
    metrics.replaceChildren(
      makeMetric("Total inquiries", summary.summary.total),
      makeMetric("Won", summary.summary.won),
      makeMetric("Conversion rate", `${summary.summary.conversion_rate}%`, "Won / all inquiries"),
      makeMetric("Campaigns", campaigns.campaigns.reduce((sum, item) => sum + Number(item.count), 0)),
      makeMetric("Most requested service", services.services[0]?.service || "No data")
    );
    siteMetrics.replaceChildren(
      makeMetric("Page views", site.site.page_views),
      makeMetric("CTA clicks", site.site.cta_clicks),
      makeMetric("Phone clicks", site.site.phone_clicks),
      makeMetric("WhatsApp clicks", site.site.whatsapp_clicks),
      makeMetric("Form submissions", site.site.form_submissions),
      makeMetric("Form conversion", `${site.site.form_conversion_rate}%`, "Submissions / page views")
    );
    const topPages = document.getElementById("top-pages");
    topPages.replaceChildren(node("h3", "subsection-heading", "Most visited pages"));
    if (!site.top_pages.length) topPages.append(node("p", "muted", "No website events recorded in the last 30 days."));
    for (const page of site.top_pages) {
      const row = node("div", "data-row");
      row.append(node("span", "", page.page_path));
      row.append(node("span", "muted", `${page.page_views} views · ${page.cta_clicks} CTA clicks`));
      topPages.append(row);
    }
    drawChart("chart-timeseries", {
      type: "line",
      data: {
        labels: timeseries.timeseries.map((item) => item.date.slice(5)),
        datasets: [{
          label: "Inquiries",
          data: timeseries.timeseries.map((item) => item.total),
          borderColor: "#2e6a4e",
          backgroundColor: "rgba(46,106,78,.12)",
          fill: true,
          tension: 0.25
        }]
      },
      options: { scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
    });
    const doughnut = (rows, label, value, id) => drawChart(id, {
      type: "doughnut",
      data: {
        labels: rows.map((item) => item[label]),
        datasets: [{ data: rows.map((item) => item[value]), backgroundColor: chartColors, borderWidth: 0 }]
      },
      options: { plugins: { legend: { position: "bottom" } } }
    });
    doughnut(services.services, "service", "count", "chart-services");
    doughnut(sources.sources, "source", "count", "chart-sources");
    drawChart("chart-status", {
      type: "bar",
      data: {
        labels: inquiryStatuses.map(titleCase),
        datasets: [{
          label: "Inquiries",
          data: inquiryStatuses.map((status) => summary.summary[status] || 0),
          backgroundColor: chartColors
        }]
      },
      options: { scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }, plugins: { legend: { display: false } } }
    });
    drawChart("chart-campaigns", {
      type: "bar",
      data: {
        labels: campaigns.campaigns.map((item) => titleCase(item.status)),
        datasets: [{ label: "Campaign leads", data: campaigns.campaigns.map((item) => item.count), backgroundColor: chartColors }]
      },
      options: { scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }, plugins: { legend: { display: false } } }
    });
    drawChart("chart-locations", {
      type: "bar",
      data: {
        labels: locations.locations.map((item) => item.location),
        datasets: [{ label: "Campaigns", data: locations.locations.map((item) => item.count), backgroundColor: "#e0ad00" }]
      },
      options: { indexAxis: "y", scales: { x: { beginAtZero: true, ticks: { precision: 0 } } }, plugins: { legend: { display: false } } }
    });
    const exportButton = document.getElementById("export-analytics");
    exportButton.addEventListener("click", async () => {
      exportButton.disabled = true;
      try {
        await downloadFile("/api/admin/analytics/export", "odads-analytics.csv", "text/csv");
        showMessage("Analytics CSV downloaded.");
      } catch (error) {
        showMessage(error.message, true);
      } finally {
        exportButton.disabled = false;
      }
    }, { once: true });
  } catch (error) {
    metrics.replaceChildren(makeEmpty("Analytics could not be loaded."));
    siteMetrics.replaceChildren(makeEmpty("Website activity could not be loaded."));
    showMessage(error.message, true);
  }
}

async function loadUsers() {
  const tbody = document.getElementById("users-table-body");
  try {
    const result = await request("/api/admin/users");
    tbody.replaceChildren();
    if (!result.users.length) {
      const row = node("tr");
      const cell = node("td", "table-empty", "No team members found.");
      cell.colSpan = 5;
      row.append(cell);
      tbody.append(row);
    }
    for (const user of result.users) {
      const row = node("tr");
      addFormCell(row, user.name);
      addFormCell(row, user.email);
      addFormCell(row, titleCase(user.role));
      const state = node("td");
      state.append(makeBadge(user.is_active ? "active" : "inactive"));
      row.append(state);
      const actionCell = node("td");
      const actions = node("div", "user-actions");
      const toggle = makeButton(user.is_active ? "Deactivate" : "Reactivate", "button button-small button-outline");
      toggle.addEventListener("click", async () => {
        if (user.is_active && !window.confirm(`Deactivate ${user.name}? Their current sessions will stop working.`)) return;
        toggle.disabled = true;
        try {
          await request(`/api/admin/users/${user.id}`, {
            method: "PATCH",
            body: { is_active: !user.is_active }
          });
          showMessage(`User ${user.is_active ? "deactivated" : "reactivated"}.`);
          await loadUsers();
        } catch (error) {
          showMessage(error.message, true);
        } finally {
          toggle.disabled = false;
        }
      });
      const resetForm = node("form", "reset-password-form");
      const password = node("input");
      password.type = "password";
      password.name = "password";
      password.minLength = 12;
      password.maxLength = 72;
      password.autocomplete = "new-password";
      password.placeholder = "New password";
      password.required = true;
      password.setAttribute("aria-label", `New password for ${user.name}`);
      const reset = makeButton("Reset password", "button button-small button-outline", "submit");
      resetForm.append(password, reset);
      resetForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        reset.disabled = true;
        try {
          await request(`/api/admin/users/${user.id}`, {
            method: "PATCH",
            body: { password: password.value }
          });
          resetForm.reset();
          showMessage(`Password reset for ${user.name}.`);
        } catch (error) {
          showMessage(error.message, true);
        } finally {
          reset.disabled = false;
        }
      });
      actions.append(toggle, resetForm);
      actionCell.append(actions);
      row.append(actionCell);
      tbody.append(row);
    }
  } catch (error) {
    tbody.replaceChildren();
    const row = node("tr");
    const cell = node("td", "table-empty", error.message);
    cell.colSpan = 5;
    row.append(cell);
    tbody.append(row);
    showMessage(error.message, true);
  }
  const form = document.getElementById("create-user-form");
  if (form.dataset.bound !== "true") {
    form.dataset.bound = "true";
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      const values = formValues(form);
      try {
        await request("/api/admin/users", {
          method: "POST",
          body: {
            name: values.name.trim(),
            email: values.email.trim(),
            password: values.password,
            role: values.role
          }
        });
        form.reset();
        showMessage("Team account created.");
        await loadUsers();
      } catch (error) {
        showMessage(error.message, true);
      } finally {
        button.disabled = false;
      }
    });
  }
}

async function loadInvites() {
  const list = document.getElementById("pending-invites");
  if (!list) return;
  try {
    const result = await request("/api/admin/invites");
    list.replaceChildren();
    if (!result.invites.length) { list.append(node("p", "muted", "No pending invites.")); return; }
    for (const invite of result.invites) {
      const row = node("div", "data-row");
      const details = node("span", "", `${invite.email} · ${titleCase(invite.role)} · expires ${formatDate(invite.expires_at)}`);
      const actions = node("span", "action-row");
      const resend = makeButton("Resend", "button button-small button-outline");
      resend.addEventListener("click", async () => { resend.disabled = true; try { const fresh = await request(`/api/admin/invites/${invite.id}/resend`, { method: "POST" }); showOneTimeInvite(fresh); await loadInvites(); } catch (error) { showMessage(error.message, true); } finally { resend.disabled = false; } });
      const revoke = makeButton("Revoke", "button button-small button-outline");
      revoke.addEventListener("click", async () => { revoke.disabled = true; try { await request(`/api/admin/invites/${invite.id}`, { method: "DELETE" }); showMessage("Invite revoked."); await loadInvites(); } catch (error) { showMessage(error.message, true); } finally { revoke.disabled = false; } });
      actions.append(resend, revoke); row.append(details, actions); list.append(row);
    }
  } catch (error) { list.replaceChildren(node("p", "muted", error.message)); }
}

function showOneTimeInvite(result) {
  const box = document.getElementById("new-invite");
  if (!box) return;
  box.replaceChildren(node("strong", "", "Copy this invite link now — it will not be shown again."));
  const link = node("input"); link.type = "text"; link.readOnly = true; link.value = result.invite_link; link.className = "invite-link-input";
  const copy = makeButton("Copy link", "button button-small button-outline");
  copy.addEventListener("click", async () => { await navigator.clipboard.writeText(result.invite_link); copy.textContent = "Copied"; });
  const whatsapp = makeLink("Share on WhatsApp", result.whatsapp_link, "button button-small button-outline"); whatsapp.target = "_blank"; whatsapp.rel = "noopener noreferrer";
  box.append(link, copy, whatsapp); box.hidden = false;
}

async function initializeUsers() {
  await loadUsers();
  await loadInvites();
  const form = document.getElementById("invite-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault(); const button = form.querySelector('button[type="submit"]'); button.disabled = true;
    const values = formValues(form);
    try { const result = await request("/api/admin/invites", { method: "POST", body: { email: values.email.trim(), role: values.role } }); form.reset(); showOneTimeInvite(result); showMessage("Invite created."); await loadInvites(); }
    catch (error) { showMessage(error.message, true); }
    finally { button.disabled = false; }
  });
}

if (pageName === "login") {
  void startLogin();
} else {
  void initializeAuthenticatedPage();
}
