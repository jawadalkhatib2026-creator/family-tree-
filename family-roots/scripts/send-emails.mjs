// Daily job: finds events and birthdays that are today (or N days away) and emails them via Brevo.
// Runs in GitHub Actions. Needs Node 18+ (built-in fetch). No dependencies.

const {SUPABASE_URL, SUPABASE_SERVICE_KEY, BREVO_API_KEY, SENDER_EMAIL,
  SENDER_NAME = "Family Roots", TZ = "Asia/Amman", APP_URL = "", DRY_RUN = "0"} = process.env;

const missing = ["SUPABASE_URL", "SUPABASE_SERVICE_KEY", "BREVO_API_KEY", "SENDER_EMAIL"].filter(k => !process.env[k]);
if (missing.length) { console.error("Missing secrets: " + missing.join(", ")); process.exit(1); }
const dry = DRY_RUN === "1";
const MAX_RECIPIENTS_PER_TREE = 10;

const L = {
  en: {today: "Today", tomorrow: "Tomorrow", inDays: n => `In ${n} days`, bday: n => `${n}'s birthday`, turns: a => `turns ${a}`,
       subjToday: x => `🎉 Today: ${x}`, subjSoon: x => `Coming up: ${x}`, open: "Open Family Roots",
       foot: "You get this because email reminders are on in a Family Roots account.", dir: "ltr"},
  ar: {today: "اليوم", tomorrow: "غداً", inDays: n => `بعد ${n} أيام`, bday: n => `عيد ميلاد ${n}`, turns: a => `يكمل ${a} سنة`,
       subjToday: x => `🎉 اليوم: ${x}`, subjSoon: x => `قريباً: ${x}`, open: "افتح شجرة العائلة",
       foot: "وصلتك هذه الرسالة لأن تذكيرات البريد مفعّلة في حساب شجرة العائلة.", dir: "rtl"},
};

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const isEmail = s => /^\S+@\S+\.\S+$/.test(s || "");
const dayNum = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / 864e5);
const [ty, tm, td] = new Intl.DateTimeFormat("en-CA", {timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit"})
  .format(new Date()).split("-").map(Number);
const todayN = dayNum(ty, tm, td);

function parseDate(s) {
  s = String(s || "").trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/), r = m && {y: +m[1], m: +m[2], d: +m[3]};
  if (!m) { m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/); r = m && {y: +m[3], m: +m[2], d: +m[1]}; }
  return r && r.m >= 1 && r.m <= 12 && r.d >= 1 && r.d <= 31 ? r : null;
}
function nextOcc(dt, yearly) {
  if (!yearly) { const x = dayNum(dt.y, dt.m, dt.d); return x >= todayN ? {days: x - todayN, y: dt.y} : null; }
  let y = ty, x = dayNum(y, dt.m, dt.d);
  if (x < todayN) { y++; x = dayNum(y, dt.m, dt.d); }
  return {days: x - todayN, y};
}

async function loadTrees() {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/trees?select=email,data&limit=1000`, {
    headers: {apikey: SUPABASE_SERVICE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`},
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  return res.json();
}

function collect(row) {
  const owner = row.email, data = row.data || {}, S = data.settings || {};
  const lang = S.lang === "ar" ? "ar" : "en", l = L[lang];
  const perPerson = new Map(); // email -> items
  const add = (to, item) => to.forEach(e => { if (!perPerson.has(e) && perPerson.size >= MAX_RECIPIENTS_PER_TREE) return; (perPerson.get(e) ?? perPerson.set(e, []).get(e)).push(item); });

  const trees = Array.isArray(data.trees) ? data.trees.slice(0, 20) : [{name: "", people: data.people, events: data.events}];
  const multi = trees.length > 1;
  for (const tr of trees) {
  const tn = multi ? String(tr.name || "").slice(0, 60) : "";
  for (const e of Array.isArray(tr.events) ? tr.events : []) {
    const dt = parseDate(e && e.date), o = dt && nextOcc(dt, !!e.yearly), before = +e.before || 0;
    if (!o || !e.title || (o.days !== 0 && o.days !== before)) continue;
    const extras = String(e.emails || "").split(/[,;\s]+/).filter(isEmail).slice(0, 5);
    add([...new Set([owner, ...extras].filter(isEmail))], {title: String(e.title).slice(0, 120), days: o.days, note: [tn, String(e.note || "").slice(0, 300)].filter(Boolean).join(" · ")});
  }
  if (S.birthdays !== false) {
    const before = [0, 1, 3, 7].includes(+S.before) ? +S.before : 3;
    for (const p of Object.values(tr.people || {})) {
      if (!p || p.died) continue;
      const dt = parseDate(p.born), o = dt && nextOcc(dt, true);
      if (!o || (o.days !== 0 && o.days !== before)) continue;
      const name = `${p.first || ""} ${p.last || ""}`.trim() || "?";
      add([owner].filter(isEmail), {title: "🎂 " + l.bday(name), days: o.days, note: [tn, l.turns(o.y - dt.y)].filter(Boolean).join(" · ")});
    }
  }
  }
  return {lang, perPerson};
}

function compose(items, lang) {
  const l = L[lang];
  items.sort((a, b) => a.days - b.days);
  const when = d => d === 0 ? l.today : d === 1 ? l.tomorrow : l.inDays(d);
  const first = items[0], more = items.length > 1 ? ` (+${items.length - 1})` : "";
  const subject = (first.days === 0 ? l.subjToday(first.title) : l.subjSoon(first.title)) + more;
  const rows = items.map(i => `<tr><td style="padding:12px 0;border-bottom:1px solid #2b3358">
    <div style="font-size:17px;font-weight:700;color:#fff">${esc(i.title)}</div>
    <div style="font-size:14px;color:#22d3ee;margin-top:2px">${esc(when(i.days))}</div>
    ${i.note ? `<div style="font-size:14px;color:#98a2c8;margin-top:4px">${esc(i.note)}</div>` : ""}</td></tr>`).join("");
  const html = `<div dir="${l.dir}" style="background:#0a0e1f;padding:24px;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:480px;margin:auto;background:#12172e;border-radius:18px;overflow:hidden">
    <div style="background:linear-gradient(135deg,#7c5cff,#22d3ee);padding:22px;font-size:22px;font-weight:700;color:#fff">🌳 Family Roots</div>
    <table style="width:100%;border-collapse:collapse;padding:0 22px;display:table" cellpadding="0"><tbody>${rows}</tbody></table>
    ${APP_URL ? `<div style="padding:18px 22px"><a href="${esc(APP_URL)}" style="display:inline-block;background:#7c5cff;color:#fff;text-decoration:none;padding:10px 18px;border-radius:10px">${l.open}</a></div>` : ""}
    <div style="padding:14px 22px 20px;font-size:12px;color:#98a2c8">${l.foot}</div>
  </div></div>`;
  return {subject, html};
}

async function send(to, subject, html) {
  if (dry) { console.log(`[dry-run] to=${to} subject=${subject}`); return; }
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {"api-key": BREVO_API_KEY, "content-type": "application/json", accept: "application/json"},
    body: JSON.stringify({sender: {name: SENDER_NAME, email: SENDER_EMAIL}, to: [{email: to}], subject, htmlContent: html}),
  });
  if (!res.ok) throw new Error(`Brevo ${res.status}: ${await res.text()}`);
  console.log(`sent to ${to}: ${subject}`);
}

const rows = await loadTrees();
console.log(`Checking ${rows.length} tree(s) for ${ty}-${String(tm).padStart(2, "0")}-${String(td).padStart(2, "0")} (${TZ})`);
let failed = 0, sent = 0;
for (const row of rows) {
  const {lang, perPerson} = collect(row);
  for (const [to, items] of perPerson) {
    const {subject, html} = compose(items, lang);
    try { await send(to, subject, html); sent++; } catch (e) { failed++; console.error(`FAILED ${to}: ${e.message}`); }
  }
}
console.log(`Done. ${sent} email(s), ${failed} failure(s).`);
if (failed) process.exit(1);
