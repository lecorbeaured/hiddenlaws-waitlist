#!/usr/bin/env bash
# Safe to rerun: reuses anything already created. Creates the segment, three follow-up templates and the Automation in Resend.
#   RESEND_API_KEY=re_xxx MAILING_ADDRESS="your postal address" bash scripts/setup-workbook-emails.sh
set -euo pipefail
: "${RESEND_API_KEY:?set RESEND_API_KEY}"
: "${MAILING_ADDRESS:?set MAILING_ADDRESS (marketing email must show a postal address)}"
export MAILING_ADDRESS
FROM="Eric Coste <guides@hiddenlawsofmoney.com>"
BOOK="https://payhip.com/b/DzR2a"

api() { # method path [json] ; prints the body, or says what failed and returns 1
  sleep 1
  local out code body
  out=$(curl -sS -w $'\n%{http_code}' -X "$1" "https://api.resend.com$2" \
    -H "Authorization: Bearer $RESEND_API_KEY" -H "Content-Type: application/json" ${3:+-d "$3"}) || return 1
  code=${out##*$'\n'}; body=${out%$'\n'*}
  if [ "$code" -ge 300 ]; then echo "FAILED: $1 $2 (HTTP $code): $body" >&2; return 1; fi
  printf '%s' "$body"
}
post() { api POST "$1" "$2"; }
id_of() { node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).id'; }
find_id() { # list-path name ; prints the id of an existing item, or nothing
  local list
  list=$(api GET "$1?limit=100") || return 1
  printf '%s' "$list" | NAME="$2" node -e 'const d=JSON.parse(require("fs").readFileSync(0,"utf8")).data||[];const m=d.find(x=>x.name===process.env.NAME);if(m)console.log(m.id)'
}

template() { # name subject body-html
  local json id
  json=$(NAME="$1" SUBJECT="$2" BODY="$3" FROM="$FROM" node -e '
    const e=process.env;
    const html=`<!doctype html><html><body style="margin:0;background:#0b0a08;padding:24px 12px;font-family:Georgia,serif"><div style="max-width:560px;margin:0 auto;background:#16130e;border:1px solid #40372a;padding:32px;color:#e9e0c9;font-size:16px;line-height:1.7">${e.BODY}<p>Eric Coste</p><p style="color:#948c78;font-size:12px">Emerson Business Support Systems LLC, ${e.MAILING_ADDRESS}<br><a href="{{{RESEND_UNSUBSCRIBE_URL}}}" style="color:#c9a15a">Unsubscribe</a></p></div></body></html>`;
    console.log(JSON.stringify({name:e.NAME,subject:e.SUBJECT,from:e.FROM,html}))')
  id=$(find_id /templates "$1") || return 1
  if [ -z "$id" ]; then id=$(post /templates "$json" | id_of) || return 1; fi
  post "/templates/$id/publish" '{}' >/dev/null || echo "(publish skipped for $1)" >&2
  echo "$id"
}

button="<p style=\"text-align:center\"><a href=\"$BOOK\" style=\"display:inline-block;background:#c9a15a;color:#0b0a08;text-decoration:none;padding:14px 28px;font-weight:bold\">Get the book, \$26</a></p>"

T1=$(template "hlom-workbook-2" "Did you write anything down?" \
"<p>Two days ago you picked up the workbook. If it is still unopened, do one thing tonight.</p><p>List every bill and expense your next paycheck has to cover. Then write what is left. That number is where a plan starts.</p><p>It does not need to be neat. It needs to be on paper before payday.</p>")
T2=$(template "hlom-workbook-3" "Reactive or proactive?" \
"<p>A reactive money player waits for the problem, then looks for the cash. A proactive one decides where the money goes before it lands.</p><p>Think about your last three money decisions. How many were planned?</p><p>The workbook gives you the questions. The book gives you the laws behind them, all ten.</p>$button")
T3=$(template "hlom-workbook-4" "Your next payday is coming either way" \
"<p>A week ago you asked for the workbook. The next paycheck will arrive whether or not there is a plan waiting for it.</p><p>If you want the full picture, The Hidden Laws of Money is available as an instant digital download.</p>$button<p>Either way, keep using the workbook. It is yours.</p>")

SEGMENT=$(find_id /segments "HLOM Workbook")
# The segment is only a label for sorting contacts. Plans cap how many you can have, so carry on without it.
if [ -z "$SEGMENT" ]; then
  if CREATED=$(post /segments '{"name":"HLOM Workbook"}'); then SEGMENT=$(printf '%s' "$CREATED" | id_of); else echo "(continuing without a segment)"; fi
fi
post /events '{"name":"hlom.workbook_signup"}' >/dev/null || echo "(event already defined, continuing)"

EXISTING=$(find_id /automations "HLOM Workbook Follow-up")
[ -n "$EXISTING" ] || post /automations "$(cat <<JSON
{"name":"HLOM Workbook Follow-up","status":"enabled",
 "steps":[
  {"key":"start","type":"trigger","config":{"event_name":"hlom.workbook_signup"}},
  {"key":"d1","type":"delay","config":{"duration":"2 days"}},
  {"key":"e1","type":"send_email","config":{"template":{"id":"$T1"}}},
  {"key":"d2","type":"delay","config":{"duration":"2 days"}},
  {"key":"e2","type":"send_email","config":{"template":{"id":"$T2"}}},
  {"key":"d3","type":"delay","config":{"duration":"3 days"}},
  {"key":"e3","type":"send_email","config":{"template":{"id":"$T3"}}}],
 "connections":[
  {"from":"start","to":"d1"},{"from":"d1","to":"e1"},{"from":"e1","to":"d2"},
  {"from":"d2","to":"e2"},{"from":"e2","to":"d3"},{"from":"d3","to":"e3"}]}
JSON
)" >/dev/null

if [ -n "$SEGMENT" ]; then echo "Done. Add this to Vercel (hiddenlaws-waitlist): WORKBOOK_SEGMENT_ID=$SEGMENT"
else echo "Done. No segment, so nothing to add to Vercel."; fi
