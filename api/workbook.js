// POST /api/workbook  { email, name?, company (honeypot), t (ms form was open) }
// Saves the visitor to Resend, emails the free companion workbook, and sends the
// hlom.workbook_signup event that starts the follow-up Automation
// (create it once with scripts/setup-workbook-emails.sh).
//
// Vercel environment variables:
//   RESEND_API_KEY       required
//   WELCOME_FROM         required  (already set)
//   WELCOME_REPLY_TO     optional
//   WORKBOOK_SEGMENT_ID  optional  printed by the setup script

const { unsubscribeUrl, unsubscribeHeaders } = require("./_unsubscribe");

const SITE = "https://hiddenlawsofmoney.com";
const WORKBOOK = "https://payhip.com/b/XCxe1";
const RESEND = "https://api.resend.com";
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function resend(path, body) {
  const r = await fetch(RESEND + path, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

async function saveContact(email, name) {
  const base = { email, unsubscribed: false };
  if (name) base.first_name = name;
  if (process.env.WORKBOOK_AUDIENCE_ID) base.audience_id = process.env.WORKBOOK_AUDIENCE_ID;
  if (process.env.WORKBOOK_SEGMENT_ID) base.segments = [{ id: process.env.WORKBOOK_SEGMENT_ID }];
  const res = await resend("/contacts", base);
  if (!res.ok && res.status !== 409) console.error("workbook contact save failed", res.status, JSON.stringify(res.data));
  const saved = res.ok || res.status === 409;
  if (saved) {
    // A new signup is fresh consent: lift any earlier unsubscribe.
    const upd = await fetch(`${RESEND}/contacts/${encodeURIComponent(email)}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ unsubscribed: false }),
    });
    if (!upd.ok) console.error("resubscribe failed", upd.status);
  }
  return saved;
}

function emailHtml(name, unsub) {
  const hi = name ? `Hi ${esc(name)},` : "Hi,";
  return `<!doctype html><html><body style="margin:0;background:#0b0a08;padding:24px 12px;font-family:Georgia,'Times New Roman',serif">
<div style="max-width:560px;margin:0 auto;background:#16130e;border:1px solid #40372a;padding:32px;color:#e9e0c9;font-size:16px;line-height:1.7">
<p style="margin:0 0 14px">${hi}</p>
<p style="margin:0 0 14px">Here is your companion workbook for The Hidden Laws of Money.</p>
<p style="margin:22px 0;text-align:center"><a href="${WORKBOOK}" style="display:inline-block;background:#c9a15a;color:#0b0a08;text-decoration:none;padding:14px 28px;font-weight:bold">Download the workbook</a></p>
<p style="margin:0 0 14px">Start with one thing today: write down what your next paycheck has to cover, before it arrives.</p>
<p style="margin:0 0 14px">Eric Coste</p>
<p style="margin:22px 0 0;color:#948c78;font-size:12px">You received this because you asked for the workbook at hiddenlawsofmoney.com. Emerson Business Support Systems LLC, 1209 Mountain Rd Pl NE Num 4595, Albuquerque, NM 87110. <a href="${unsub}" style="color:#c9a15a">Unsubscribe</a></p>
</div></body></html>`;
}

function emailText(name, unsub) {
  return [name ? `Hi ${name},` : "Hi,", "", "Here is your companion workbook for The Hidden Laws of Money:", WORKBOOK, "",
    "Start with one thing today: write down what your next paycheck has to cover, before it arrives.", "", "Eric Coste", "Emerson Business Support Systems LLC, 1209 Mountain Rd Pl NE Num 4595, Albuquerque, NM 87110", "Unsubscribe: " + unsub].join("\n");
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  if (!process.env.RESEND_API_KEY || !process.env.WELCOME_FROM) {
    console.error("Missing RESEND_API_KEY or WELCOME_FROM");
    return res.status(500).json({ error: "Signups are temporarily unavailable. Please try again later." });
  }

  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = {}; } }
  b = b || {};

  // Bot checks: honeypot filled, or form submitted impossibly fast. Pretend success.
  if (b.company || (typeof b.t === "number" && b.t < 1500)) return res.status(200).json({ ok: true });

  const email = String(b.email || "").trim().toLowerCase().slice(0, 254);
  const name = String(b.name || "").trim().replace(/[\r\n<>]/g, "").slice(0, 60);
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "Enter a valid email address." });

  const unsub = unsubscribeUrl(email);
  const [, sent] = await Promise.all([
    saveContact(email, name),
    resend("/emails", {
      from: process.env.WELCOME_FROM,
      to: [email],
      ...(process.env.WELCOME_REPLY_TO ? { reply_to: process.env.WELCOME_REPLY_TO } : {}),
      subject: "Your free companion workbook",
      headers: unsubscribeHeaders(unsub),
      html: emailHtml(name, unsub),
      text: emailText(name, unsub),
      tags: [{ name: "type", value: "workbook" }],
    }),
  ]);

  if (!sent.ok) {
    console.error("workbook email send failed", sent.status, JSON.stringify(sent.data));
    return res.status(502).json({ error: "We could not send your workbook just now. Please try again in a minute." });
  }

  // Await it: a serverless function can be frozen as soon as it responds.
  const ev = await resend("/events/send", { event: "hlom.workbook_signup", email, payload: { name } });
  if (!ev.ok) console.error("workbook event failed", ev.status, JSON.stringify(ev.data));

  return res.status(200).json({ ok: true });
};
