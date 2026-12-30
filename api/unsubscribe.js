// GET  /api/unsubscribe?e=..&t=..  shows a confirm button (so link scanners cannot unsubscribe anyone)
// POST /api/unsubscribe?e=..&t=..  unsubscribes: used by that button and by mail apps (RFC 8058)
// A globally unsubscribed Resend contact also stops receiving Automation emails.
const { verify } = require("./_unsubscribe");

const RESEND = "https://api.resend.com";

async function resend(method, path, body) {
  const r = await fetch(RESEND + path, {
    method,
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { ok: r.ok, status: r.status };
}

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>
<body style="margin:0;background:#0b0a08;color:#e9e0c9;font-family:Georgia,serif;padding:48px 16px;text-align:center">
<main style="max-width:480px;margin:0 auto;background:#16130e;border:1px solid #40372a;padding:32px">
<h1 style="font-weight:normal;font-size:24px">${title}</h1>${body}
<p><a href="/" style="color:#c9a15a">hiddenlawsofmoney.com</a></p></main></body></html>`;

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).end();
  }

  const { e, t } = req.query || {};
  const email = verify(e, t);
  if (!email) {
    return res.status(400).send(page("This link did not work", "<p>Reply to any of our emails with \"stop\" and we will remove you.</p>"));
  }

  if (req.method === "GET") {
    const action = `/api/unsubscribe?e=${encodeURIComponent(e)}&amp;t=${encodeURIComponent(t)}`;
    return res.status(200).send(page("Stop these emails?",
      `<form method="post" action="${action}"><button type="submit" style="background:#c9a15a;color:#0b0a08;border:0;padding:14px 28px;font:bold 16px Georgia,serif;cursor:pointer">Unsubscribe</button></form>`));
  }

  let r = await resend("PATCH", `/contacts/${encodeURIComponent(email)}`, { unsubscribed: true });
  // No contact yet (the save failed at signup): create one already unsubscribed.
  if (r.status === 404) r = await resend("POST", "/contacts", { email, unsubscribed: true });
  if (!r.ok) {
    console.error("unsubscribe failed", r.status);
    return res.status(502).send(page("Something went wrong", "<p>Please try the link again in a minute, or reply \"stop\" to any of our emails.</p>"));
  }
  return res.status(200).send(page("You are unsubscribed", "<p>You will not receive any more of these emails.</p>"));
};
