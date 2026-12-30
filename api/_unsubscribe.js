// Signed unsubscribe links for emails sent directly through /emails.
// (Resend only fills {{{RESEND_UNSUBSCRIBE_URL}}} in Broadcasts and Automations.)
// Files starting with "_" are not exposed as Vercel endpoints.
const crypto = require("crypto");

const SITE = "https://hiddenlawsofmoney.com";

// UNSUBSCRIBE_SECRET is optional. Changing whichever key is in use breaks old links.
const secret = () => process.env.UNSUBSCRIBE_SECRET || process.env.RESEND_API_KEY;

const sign = (email) => crypto.createHmac("sha256", secret()).update("unsubscribe:" + email).digest("base64url");

function unsubscribeUrl(email) {
  return `${SITE}/api/unsubscribe?e=${Buffer.from(email).toString("base64url")}&t=${sign(email)}`;
}

// Returns the email address if the signature matches, otherwise null.
function verify(e, t) {
  if (typeof e !== "string" || typeof t !== "string" || !secret()) return null;
  const email = Buffer.from(e, "base64url").toString("utf8");
  const want = Buffer.from(sign(email));
  const got = Buffer.from(t);
  return want.length === got.length && crypto.timingSafeEqual(want, got) ? email : null;
}

// Headers that make Gmail, Yahoo and Apple Mail show their own unsubscribe button.
const unsubscribeHeaders = (url) => ({
  "List-Unsubscribe": `<${url}>`,
  "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
});

module.exports = { unsubscribeUrl, unsubscribeHeaders, verify };
