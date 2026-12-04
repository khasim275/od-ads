import nodemailer from "nodemailer";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatInquiryTime(date = new Date()) {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata"
  }).format(date);
}

/**
 * Sends the optional new-inquiry email after the inquiry has been saved.
 * @param {object} inquiry
 * @returns {Promise<{sent: boolean, skipped?: boolean}>}
 */
export async function sendInquiryNotification(inquiry) {
  const user = process.env.MAIL_USER;
  const password = process.env.MAIL_APP_PASSWORD;
  if (!user || !password) return { sent: false, skipped: true };

  const businessPhone = process.env.BUSINESS_PHONE || "8247447276";
  const whatsappNumber = process.env.WHATSAPP_NUMBER || "918247447276";
  const mailTo = process.env.MAIL_TO || "we.odads@gmail.com";
  const baseUrl = (process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`)
    .replace(/\/+$/, "");
  const adminUrl = `${baseUrl}/admin/inquiries/${encodeURIComponent(inquiry.id)}`;
  const receivedAt = formatInquiryTime(new Date(inquiry.created_at || Date.now()));
  const rows = [
    ["Name", inquiry.name],
    ["Business", inquiry.business],
    ["Email", inquiry.email],
    ["Phone", inquiry.phone || "Not provided"],
    ["Service", inquiry.service],
    ["Source", inquiry.source],
    ["Message", inquiry.message || "Not provided"],
    ["Received (IST)", receivedAt]
  ];
  const text = [
    "A new OD ADS inquiry has been received.",
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    `OD ADS phone: ${businessPhone} (tel:+918247447276)`,
    `WhatsApp: https://wa.me/${whatsappNumber}`,
    `Admin inquiry: ${adminUrl}`
  ].join("\n");
  const htmlRows = rows.map(([label, value]) =>
    `<tr><th align="left">${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`
  ).join("");

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass: password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000
  });

  await transporter.sendMail({
    from: user,
    to: mailTo,
    replyTo: inquiry.email,
    subject: `New OD ADS inquiry (#${inquiry.id})`,
    text,
    html: `<p>A new OD ADS inquiry has been received.</p>
      <table>${htmlRows}</table>
      <p>OD ADS phone: <a href="tel:+918247447276">${escapeHtml(businessPhone)}</a><br>
      WhatsApp: <a href="https://wa.me/${escapeHtml(whatsappNumber)}">Chat on WhatsApp</a><br>
      <a href="${escapeHtml(adminUrl)}">Open inquiry in admin</a></p>`
  });

  return { sent: true };
}

export async function sendInviteNotification(invite, link) {
  const user = process.env.MAIL_USER;
  const password = process.env.MAIL_APP_PASSWORD;
  if (!user || !password) return { sent: false, skipped: true };
  const mailTo = invite.email;
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass: password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000
  });
  await transporter.sendMail({
    from: user,
    to: mailTo,
    subject: "Your OD ADS Campaign Desk invitation",
    text: `You have been invited to OD ADS Campaign Desk as ${invite.role}. This link expires in 48 hours: ${link}`,
    html: `<p>You have been invited to OD ADS Campaign Desk as ${escapeHtml(invite.role)}.</p><p><a href="${escapeHtml(link)}">Accept invitation</a></p><p>This link expires in 48 hours.</p>`
  });
  return { sent: true };
}
