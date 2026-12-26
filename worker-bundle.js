// src/core.js
var CONSENT_VERSION = "2026-12-23-v1";
function validEmail(e) {
  return typeof e === "string" && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());
}
function normEmail(e) {
  return String(e || "").trim().toLowerCase();
}
function cleanPrefs(p = {}) {
  const channels = ["email", "push", "both"].includes(p.channel) ? p.channel : "email";
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(p.time || "") ? p.time : "08:00";
  let tz = "Asia/Kabul";
  try {
    Intl.DateTimeFormat("en", { timeZone: p.timezone });
    tz = p.timezone;
  } catch (e) {
  }
  return {
    channel: channels,
    frequency: ["daily", "weekly", "monthly"].includes(p.frequency) ? p.frequency : p.frequency === "near_deadline" ? "monthly" : "daily",
    time,
    timezone: tz,
    lang: (p.lang || p.language) === "en" ? "en" : "fa",
    language: (p.lang || p.language) === "en" ? "en" : "fa",
    onlySuitable: p.onlySuitable !== false,
    profile: {
      citizenship: String(p.profile?.citizenship || "AF").slice(0, 3).toUpperCase(),
      residence: String(p.profile?.residence || "AF").slice(0, 3).toUpperCase(),
      level: ["bachelor", "master", "phd"].includes(p.profile?.level) ? p.profile.level : "",
      field: String(p.profile?.field || "general").slice(0, 40),
      destinations: Array.isArray(p.profile?.destinations) ? p.profile.destinations.slice(0, 12).map((x) => String(x).slice(0, 60)) : [],
      funding: ["any", "full", "tuition_stipend"].includes(p.profile?.funding) ? p.profile.funding : "any"
    }
  };
}
function eligibilityOf(item, profile) {
  const e = item.eligibility || {};
  const c = profile.citizenship;
  if (Array.isArray(e.excludedCitizenships) && e.excludedCitizenships.includes(c)) return "ineligible";
  if (Array.isArray(e.citizenships)) return e.citizenships.includes(c) ? "eligible" : "ineligible";
  if (e.citizenships === "all") return "eligible";
  if (c === "AF" && item.afghanStatus === "explicit") return "eligible";
  return "check";
}
function itemLevels(item) {
  if (item.eligibility?.levels?.length) return item.eligibility.levels;
  return item.degree === "both" ? ["bachelor", "master"] : [item.degree].filter(Boolean);
}
function scoreItem(item, profile, now = /* @__PURE__ */ new Date()) {
  const el = eligibilityOf(item, profile);
  let score = 0;
  if (el === "eligible") score += 40;
  else if (el === "check") score += 14;
  else return { score: 0, eligibility: el };
  if (profile.level && itemLevels(item).includes(profile.level)) score += 25;
  const tags = item.eligibility?.fieldTags || [];
  if (profile.field && profile.field !== "general" && (tags.includes(profile.field) || tags.includes("general"))) score += 12;
  if (item.fundingLevel === "full") score += 12;
  else if ((item.covers || []).includes("stipend")) score += 8;
  if (item.status === "open") score += 8;
  else if (item.status === "soon") score += 5;
  if (profile.destinations?.length && profile.destinations.some((d) => String(item.countryEn || "").toLowerCase().includes(String(d).toLowerCase()))) score += 8;
  const lv = item.lastVerified ? new Date(item.lastVerified) : null;
  const isNew = !!lv && now - lv >= 0 && now - lv <= 7 * 864e5;
  return { score: Math.min(98, score), eligibility: el, isNew };
}
function buildDigest(items, prefs, { now = /* @__PURE__ */ new Date(), sentSlugs = /* @__PURE__ */ new Set(), limit = 5 } = {}) {
  const profile = prefs.profile;
  let rows = items.filter((it) => it.status !== "closed" && it.url && !sentSlugs.has(it.slug)).map((it) => ({ item: it, ...scoreItem(it, profile, now) })).filter((r) => r.eligibility !== "ineligible");
  const days = prefs.frequency === "monthly" ? 31 : prefs.frequency === "weekly" ? 7 : 2;
  const inWindow = (r, maxDays) => {
    const a = new Date(r.item.addedAt || r.item.lastVerified || "");
    const age = now - a;
    return !isNaN(a) && age >= -864e5 && age <= maxDays * 864e5;
  };
  let fresh = rows.filter((r) => inWindow(r, days));
  if (prefs.onlySuitable) fresh = fresh.filter((r) => r.score >= 55 && (!profile.level || itemLevels(r.item).includes(profile.level)));
  if (!fresh.length) {
    const wide = prefs.frequency === "monthly" ? 45 : prefs.frequency === "weekly" ? 21 : 14;
    fresh = rows.filter((r) => inWindow(r, wide));
    if (prefs.onlySuitable) fresh = fresh.filter((r) => r.score >= 55 && (!profile.level || itemLevels(r.item).includes(profile.level)));
  }
  rows = fresh;
  rows.sort((a, b) => b.isNew - a.isNew || b.score - a.score || String(a.item.deadline || "9999").localeCompare(String(b.item.deadline || "9999")));
  return rows.slice(0, limit);
}
var esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function digestContent(rows, prefs, { unsubscribeUrl = "", date = /* @__PURE__ */ new Date() } = {}) {
  const en = prefs.lang === "en";
  const day = date.toISOString().slice(0, 10);
  const freqFa = { daily: "\u0631\u0648\u0632\u0627\u0646\u0647", weekly: "\u0647\u0641\u062A\u06AF\u06CC", monthly: "\u0645\u0627\u0647\u0627\u0646\u0647" }[prefs.frequency] || "\u0631\u0648\u0632\u0627\u0646\u0647";
  const freqEn = { daily: "daily", weekly: "weekly", monthly: "monthly" }[prefs.frequency] || "daily";
  const subject = en ? `Your ${freqEn} ScholarTips digest \u2014 ${rows.length} suitable ${rows.length === 1 ? "opportunity" : "opportunities"} for you` : `\u062E\u0644\u0627\u0635\u0647 ${freqFa} \u0627\u0633\u06A9\u0627\u0644\u0631\u200C\u062A\u06CC\u067E\u0633 \u2014 ${rows.length} \u0641\u0631\u0635\u062A \u0645\u0646\u0627\u0633\u0628 \u0628\u0631\u0627\u06CC \u0634\u0645\u0627`;
  const hello = en ? "Hello dear friend," : "\u0633\u0644\u0627\u0645 \u062F\u0648\u0633\u062A \u0639\u0632\u06CC\u0632\u060C";
  const intro = en ? `We searched the newest scholarships for your profile and found ${rows.length} suitable ${rows.length === 1 ? "opportunity" : "opportunities"} for you. Take a look \u2014 one of them may be the door you have been waiting for.` : `\u062A\u0627\u0632\u0647\u200C\u062A\u0631\u06CC\u0646 \u0628\u0648\u0631\u0633\u06CC\u0647\u200C\u0647\u0627 \u0631\u0627 \u0628\u0631\u0627\u06CC \u067E\u0631\u0648\u0641\u0627\u06CC\u0644 \u0634\u0645\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0631\u062F\u06CC\u0645 \u0648 ${rows.length} \u0641\u0631\u0635\u062A \u0645\u0646\u0627\u0633\u0628 \u0628\u0631\u0627\u06CC\u200C\u062A\u0627\u0646 \u067E\u06CC\u062F\u0627 \u0634\u062F. \u0646\u06AF\u0627\u0647\u06CC \u0628\u06CC\u0646\u062F\u0627\u0632\u06CC\u062F\u061B \u0634\u0627\u06CC\u062F \u06CC\u06A9\u06CC \u0627\u0632 \u0647\u0645\u06CC\u0646\u200C\u0647\u0627 \u0647\u0645\u0627\u0646 \u062F\u0631\u06CC \u0628\u0627\u0634\u062F \u06A9\u0647 \u0645\u0646\u062A\u0638\u0631\u0634 \u0628\u0648\u062F\u06CC\u062F.`;
  const closing = en ? "We are with you on this journey. Keep going \u2014 your future is worth it." : "\u062F\u0631 \u0627\u06CC\u0646 \u0645\u0633\u06CC\u0631 \u06A9\u0646\u0627\u0631 \u0634\u0645\u0627 \u0647\u0633\u062A\u06CC\u0645. \u0627\u062F\u0627\u0645\u0647 \u0628\u062F\u0647\u06CC\u062F\u061B \u0622\u06CC\u0646\u062F\u0647 \u0634\u0645\u0627 \u0627\u0631\u0632\u0634\u0634 \u0631\u0627 \u062F\u0627\u0631\u062F.";
  const sign = en ? "With warm wishes,\nScholarTips" : "\u0628\u0627 \u0622\u0631\u0632\u0648\u06CC \u0645\u0648\u0641\u0642\u06CC\u062A\u060C\n\u0627\u0633\u06A9\u0627\u0644\u0631\u200C\u062A\u06CC\u067E\u0633";
  const lines = rows.map((r, i) => {
    const it = r.item;
    return `${i + 1}. ${en ? it.nameEn || it.nameFa : it.nameFa || it.nameEn} \u2014 ${en ? it.countryEn || it.countryFa : it.countryFa || it.countryEn} \xB7 ${r.score}% ${en ? "match" : "\u062A\u0646\u0627\u0633\u0628"}${r.isNew ? en ? " \xB7 new" : " \xB7 \u062A\u0627\u0632\u0647" : ""}
${en ? "Deadline: " : "\u0645\u0647\u0644\u062A: "}${(en ? it.deadlineTextEn : it.deadlineText) || it.deadline || (en ? "on official page" : "\u062F\u0631 \u0635\u0641\u062D\u0647 \u0631\u0633\u0645\u06CC")}
${it.url}`;
  });
  const text = [
    hello,
    "",
    intro,
    "",
    ...lines.length ? lines : [en ? "No new suitable opportunity this time." : "\u0627\u06CC\u0646 \u0628\u0627\u0631 \u0641\u0631\u0635\u062A \u0645\u0646\u0627\u0633\u0628 \u062A\u0627\u0632\u0647\u200C\u0627\u06CC \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F."],
    "",
    en ? "See all opportunities in the app: https://raw.githubusercontent.com/sultani1993/scholartips-app/main/ScholarTips.apk" : "\u062F\u06CC\u062F\u0646 \u0647\u0645\u0647 \u0641\u0631\u0635\u062A\u200C\u0647\u0627 \u062F\u0631 \u0627\u067E: https://raw.githubusercontent.com/sultani1993/scholartips-app/main/ScholarTips.apk",
    "",
    closing,
    "",
    sign,
    unsubscribeUrl ? en ? `Unsubscribe: ${unsubscribeUrl}` : `\u0644\u063A\u0648 \u0627\u0634\u062A\u0631\u0627\u06A9: ${unsubscribeUrl}` : ""
  ].join("\n\n");
  const dir = en ? "ltr" : "rtl", align = en ? "left" : "right";
  const html = `<!doctype html><html lang="${en ? "en" : "fa"}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body dir="${dir}" style="direction:${dir};text-align:${align};font-family:Tahoma,Arial,sans-serif;color:#163b4e;background:#f4f8f9;margin:0;padding:24px 12px"><div dir="${dir}" lang="${en ? "en" : "fa"}" style="direction:${dir};text-align:${align};unicode-bidi:embed;max-width:640px;margin:auto;background:#ffffff;border-radius:20px;padding:28px 24px;border-top:6px solid #ef5b26"><div dir="${dir}" style="text-align:${align};font-size:22px;font-weight:800;color:#10364c">ScholarTips <span style="color:#ef5b26">\xB7</span> \u0627\u0633\u06A9\u0627\u0644\u0631\u200C\u062A\u06CC\u067E\u0633</div><h2 dir="${dir}" style="direction:${dir};text-align:${align};color:#10364c;margin:18px 0 8px">${esc(subject)}</h2><p dir="${dir}" style="direction:${dir};text-align:${align};line-height:1.9">${esc(hello)}</p><p dir="${dir}" style="direction:${dir};text-align:${align};line-height:1.9">${esc(intro)}</p>` + rows.map((r) => {
    const it = r.item;
    return `<div dir="${dir}" style="direction:${dir};text-align:${align};border:1px solid #dfe6e6;border-inline-start:4px solid #ef5b26;border-radius:12px;padding:14px;margin:12px 0;line-height:1.8"><b>${esc(en ? it.nameEn || it.nameFa : it.nameFa || it.nameEn)}</b> \u2014 ${esc(en ? it.countryEn || it.countryFa : it.countryFa || it.countryEn)} \xB7 ${r.score}% ${en ? "match" : "\u062A\u0646\u0627\u0633\u0628"}<div>${en ? "Deadline: " : "\u0645\u0647\u0644\u062A: "}${esc((en ? it.deadlineTextEn : it.deadlineText) || it.deadline || "")}</div><a href="${esc(it.url)}" style="color:#075f98;font-weight:700">${en ? "Official link" : "\u0644\u06CC\u0646\u06A9 \u0631\u0633\u0645\u06CC"}</a></div>`;
  }).join("") + `<p style="text-align:center;margin:22px 0"><a href="https://raw.githubusercontent.com/sultani1993/scholartips-app/main/ScholarTips.apk" style="display:inline-block;background:#075f98;color:#fff;padding:12px 22px;border-radius:12px;text-decoration:none;font-weight:700">${en ? "See all opportunities in the app" : "\u062F\u06CC\u062F\u0646 \u0647\u0645\u0647 \u0641\u0631\u0635\u062A\u200C\u0647\u0627 \u062F\u0631 \u0627\u067E"}</a></p><p dir="${dir}" style="direction:${dir};text-align:${align};line-height:1.9">${esc(closing)}</p><p dir="${dir}" style="direction:${dir};text-align:${align};line-height:1.9">${esc(sign).replace("\n", "<br>")}</p>` + (unsubscribeUrl ? `<p dir="${dir}" style="direction:${dir};text-align:${align};font-size:13px;color:#6b7f8a"><a href="${esc(unsubscribeUrl)}" style="color:#6b7f8a">${en ? "Unsubscribe" : "\u0644\u063A\u0648 \u0627\u0634\u062A\u0631\u0627\u06A9"}</a> \xB7 scholartips.eu</p>` : `<p dir="${dir}" style="direction:${dir};text-align:${align};font-size:13px;color:#6b7f8a">scholartips.eu</p>`) + `</div></body></html>`;
  const pushTitle = en ? "Suitable opportunities for you" : "\u0641\u0631\u0635\u062A\u200C\u0647\u0627\u06CC \u0645\u0646\u0627\u0633\u0628 \u0628\u0631\u0627\u06CC \u0634\u0645\u0627";
  const pushBody = rows.length ? `${rows.length} ${en ? "suitable opportunities; best:" : "\u0641\u0631\u0635\u062A \u0645\u0646\u0627\u0633\u0628\u061B \u0628\u0647\u062A\u0631\u06CC\u0646:"} ${en ? rows[0].item.nameEn || rows[0].item.nameFa : rows[0].item.nameFa || rows[0].item.nameEn} (${rows[0].score}%) \u2014 ScholarTips` : en ? "No new suitable opportunity this time. \u2014 ScholarTips" : "\u0627\u06CC\u0646 \u0628\u0627\u0631 \u0641\u0631\u0635\u062A \u0645\u0646\u0627\u0633\u0628 \u062A\u0627\u0632\u0647\u200C\u0627\u06CC \u0646\u06CC\u0633\u062A. \u2014 \u0627\u0633\u06A9\u0627\u0644\u0631\u200C\u062A\u06CC\u067E\u0633";
  return { subject, text, html, pushTitle, pushBody, day };
}
function localParts(date, timezone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const g = (t) => parts.find((p) => p.type === t)?.value;
  return { day: `${g("year")}-${g("month")}-${g("day")}`, time: `${g("hour")}:${g("minute")}` };
}
function isDue(prefs, now, lastSentDay) {
  const lp = localParts(now, prefs.timezone);
  if (lp.day === lastSentDay || lp.time < prefs.time) return null;
  if (prefs.frequency === "weekly" && lastSentDay && new Date(lp.day) - new Date(lastSentDay) < 7 * 864e5) return null;
  if (prefs.frequency === "monthly" && lastSentDay) {
    const last = /* @__PURE__ */ new Date(lastSentDay + "T00:00:00Z");
    const next = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, last.getUTCDate()));
    if (/* @__PURE__ */ new Date(lp.day + "T00:00:00Z") < next) return null;
  }
  return lp.day;
}
async function sha256Hex(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function newToken() {
  const a = new Uint8Array(32);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// src/adapters.js
async function sendBrevoEmail(env, { to, subject, text, html }, fetchFn = fetch) {
  if (!env.BREVO_API_KEY || !env.SENDER_EMAIL) return { ok: false, skipped: true, detail: "brevo_not_configured" };
  try {
    const r = await fetchFn("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: env.SENDER_NAME || "ScholarTips", email: env.SENDER_EMAIL },
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html
      })
    });
    return { ok: r.ok, status: r.status, detail: r.ok ? "sent" : (await r.text()).slice(0, 300) };
  } catch (e) {
    return { ok: false, detail: String(e).slice(0, 300) };
  }
}
async function sendWithRetry(fn, attempts = 2) {
  let last = { ok: false, detail: "not_attempted" };
  for (let i = 0; i < attempts; i++) {
    last = await fn();
    if (last.ok || last.skipped) return last;
    const transient = !last.status || last.status === 408 || last.status === 429 || last.status >= 500;
    if (!transient) break;
  }
  return last;
}
var b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
var b64urlStr = (s) => b64url(new TextEncoder().encode(s));
async function fcmAccessToken(env, fetchFn = fetch, now = /* @__PURE__ */ new Date()) {
  if (!env.FCM_SERVICE_ACCOUNT_JSON) return null;
  let sa;
  try {
    sa = JSON.parse(env.FCM_SERVICE_ACCOUNT_JSON);
  } catch (e) {
    return null;
  }
  if (!sa.client_email || !sa.private_key || !sa.project_id) return null;
  const iat = Math.floor(now.getTime() / 1e3);
  const head = b64urlStr(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64urlStr(JSON.stringify({
    iss: sa.client_email,
    sub: sa.client_email,
    aud: "https://oauth2.googleapis.com/token",
    iat,
    exp: iat + 3600,
    scope: "https://www.googleapis.com/auth/firebase.messaging"
  }));
  const pem = sa.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claim}`));
  const jwt = `${head}.${claim}.${b64url(sig)}`;
  const r = await fetchFn("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt })
  });
  if (!r.ok) return null;
  const j = await r.json();
  return { token: j.access_token, projectId: sa.project_id };
}
async function sendFcmPush(env, { deviceToken, title, body, data = {} }, fetchFn = fetch) {
  if (!env.FCM_SERVICE_ACCOUNT_JSON) return { ok: false, skipped: true, detail: "fcm_not_configured" };
  try {
    const auth = await fcmAccessToken(env, fetchFn);
    if (!auth) return { ok: false, detail: "fcm_auth_failed" };
    const r = await fetchFn(
      `https://fcm.googleapis.com/v1/projects/${auth.projectId}/messages:send`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${auth.token}`, "content-type": "application/json" },
        body: JSON.stringify({ message: {
          token: deviceToken,
          notification: { title, body },
          data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
          android: { priority: "high", ttl: "604800s", collapse_key: "scholartips_daily_digest", notification: { channel_id: "scholartips_daily_v2", notification_priority: "PRIORITY_HIGH", visibility: "PUBLIC", sticky: false, local_only: false, default_sound: true, default_vibrate_timings: true } }
        } })
      }
    );
    return { ok: r.ok, status: r.status, detail: r.ok ? "sent" : (await r.text()).slice(0, 300) };
  } catch (e) {
    return { ok: false, detail: String(e).slice(0, 300) };
  }
}

// src/podcast.js
var json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
var MAX_AUDIO_BYTES = 20 * 1024 * 1024;
var EXT = { "audio/webm": "webm", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav", "audio/x-wav": "wav", "audio/aac": "aac" };
function timingSafeEqual(a, b) {
  a = String(a || "");
  b = String(b || "");
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0 && a.length > 0;
}
function parseChapters(text) {
  return String(text || "").split(/\r?\n/).map((line) => {
    const m = line.trim().match(/^(?:(\d+):)?([0-5]?\d):([0-5]\d)\s+(.+)$/) || line.trim().match(/^(\d+):([0-5]\d)\s+(.+)$/);
    if (!m) return null;
    const t = m.length === 5 ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
    const title = (m.length === 5 ? m[4] : m[3]).trim().slice(0, 120);
    return title ? { t, titleFa: title, titleEn: title } : null;
  }).filter(Boolean).sort((a, b) => a.t - b.t).slice(0, 50);
}
function slugifyPodcast(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "episode-" + Date.now();
}
function b64(bytes) {
  let bin = "";
  const CH = 32768;
  for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(bin);
}
function b64Text(text) {
  return b64(new TextEncoder().encode(text));
}
function fromB64Text(s) {
  const bin = atob(String(s || "").replace(/\n/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
async function gh(env, path, init = {}) {
  const repo = env.GITHUB_REPO || "sultani1993/scholartips-app";
  const fetchFn = env.__fetch || fetch;
  return fetchFn(`https://api.github.com/repos/${repo}/contents/${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      accept: "application/vnd.github+json",
      "user-agent": "scholartips-podcast-upload",
      "content-type": "application/json",
      ...init.headers || {}
    }
  });
}
async function handlePodcastUpload(req, env) {
  if (!env.GITHUB_TOKEN) return json({
    ok: false,
    error: "podcast_not_configured",
    detail: "GITHUB_TOKEN secret is not set on the Worker"
  }, 503);
  let form;
  try {
    form = await req.formData();
  } catch (e) {
    return json({ ok: false, error: "bad_form" }, 400);
  }
  const audio = form.get("audio");
  if (!audio || typeof audio.arrayBuffer !== "function") return json({ ok: false, error: "audio_required" }, 400);
  const mime = String(audio.type || "").split(";")[0].trim().toLowerCase();
  const ext = EXT[mime];
  if (!ext) return json({ ok: false, error: "unsupported_audio_type", mime }, 415);
  if (audio.size > MAX_AUDIO_BYTES) return json({ ok: false, error: "audio_too_large", maxBytes: MAX_AUDIO_BYTES }, 413);
  if (audio.size < 1024) return json({ ok: false, error: "audio_too_small" }, 400);
  const slug = slugifyPodcast(form.get("slug") || form.get("titleEn") || "");
  const titleFa = String(form.get("titleFa") || "").trim().slice(0, 200);
  const titleEn = String(form.get("titleEn") || "").trim().slice(0, 200);
  if (!titleFa && !titleEn) return json({ ok: false, error: "title_required" }, 400);
  const durationSec = Math.max(0, Math.min(4 * 3600, Math.round(Number(form.get("durationSec") || 0) || 0)));
  const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[-:]/g, "").replace(/\..+$/, "").replace("T", "-");
  const audioPath = `podcast/${slug}-${stamp}.${ext}`;
  const bytes = new Uint8Array(await audio.arrayBuffer());
  const up = await gh(env, audioPath, { method: "PUT", body: JSON.stringify({
    message: `Add podcast audio ${slug}`,
    content: b64(bytes),
    branch: "main"
  }) });
  if (!up.ok) return json({
    ok: false,
    error: "github_audio_failed",
    status: up.status,
    detail: (await up.text()).slice(0, 300)
  }, 502);
  const repo = env.GITHUB_REPO || "sultani1993/scholartips-app";
  const audioUrl = `https://raw.githubusercontent.com/${repo}/main/${audioPath}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const got = await gh(env, "feed.json?ref=main");
    if (!got.ok) return json({ ok: false, error: "github_feed_read_failed", status: got.status, audioUrl }, 502);
    const meta = await got.json();
    let feed;
    try {
      feed = JSON.parse(fromB64Text(meta.content));
    } catch (e) {
      return json({ ok: false, error: "feed_parse_failed", audioUrl }, 502);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString().replace(/\.\d+Z$/, "+00:00");
    const items = Array.isArray(feed.podcastItems) ? feed.podcastItems : [];
    const idx = items.findIndex((p) => p && p.slug === slug);
    const prev = idx >= 0 ? items[idx] : {};
    const ep = {
      ...prev,
      id: prev.id || "podcast-" + slug,
      slug,
      titleFa: titleFa || prev.titleFa || titleEn,
      titleEn: titleEn || prev.titleEn || titleFa,
      descriptionFa: String(form.get("descriptionFa") || prev.descriptionFa || "").slice(0, 4e3),
      descriptionEn: String(form.get("descriptionEn") || prev.descriptionEn || "").slice(0, 4e3),
      categoryFa: String(form.get("categoryFa") || prev.categoryFa || "\u0631\u0627\u0647\u0646\u0645\u0627\u06CC \u0628\u0648\u0631\u0633\u06CC\u0647").slice(0, 80),
      categoryEn: String(form.get("categoryEn") || prev.categoryEn || "Scholarship guidance").slice(0, 80),
      transcriptFa: String(form.get("transcriptFa") || prev.transcriptFa || "").slice(0, 6e4),
      transcriptEn: String(form.get("transcriptEn") || prev.transcriptEn || "").slice(0, 6e4),
      audioUrl,
      durationSec: durationSec || prev.durationSec || 0,
      audioStatusFa: "",
      audioStatusEn: "",
      voiceLabelFa: "\u0635\u062F\u0627\u06CC \u0627\u0646\u0633\u0627\u0646\u06CC \u2014 \u0636\u0628\u0637\u200C\u0634\u062F\u0647 \u062A\u0648\u0633\u0637 ScholarTips",
      voiceLabelEn: "Human voice \u2014 recorded by ScholarTips",
      publishedAt: now,
      addedAt: prev.addedAt || now,
      chapters: parseChapters(form.get("chapters")).length ? parseChapters(form.get("chapters")) : Array.isArray(prev.chapters) ? prev.chapters : [],
      relatedLinks: Array.isArray(prev.relatedLinks) ? prev.relatedLinks : []
    };
    if (idx >= 0) items[idx] = ep;
    else items.unshift(ep);
    feed.podcastItems = items;
    feed.updatedAt = now;
    const put = await gh(env, "feed.json", { method: "PUT", body: JSON.stringify({
      message: `Publish podcast episode ${slug}`,
      sha: meta.sha,
      branch: "main",
      content: b64Text(JSON.stringify(feed, null, 1) + "\n")
    }) });
    if (put.ok) return json({ ok: true, slug, audioUrl, episodes: items.length, publishedAt: now });
    if (put.status !== 409 && put.status !== 422)
      return json({
        ok: false,
        error: "github_feed_write_failed",
        status: put.status,
        audioUrl,
        detail: (await put.text()).slice(0, 300)
      }, 502);
  }
  return json({ ok: false, error: "github_feed_conflict", audioUrl }, 409);
}

// src/auth.js
var ROLES = ["owner", "admin", "editor"];
var PERMISSIONS = {
  owner: ["podcast:upload", "admins:manage", "audit:view", "content:manage"],
  admin: ["podcast:upload", "content:manage"],
  editor: ["podcast:upload"]
};
var can = (user, perm) => !!user && user.status === "active" && (PERMISSIONS[user.role] || []).includes(perm);
var SESSION_MS = 12 * 36e5;
var INVITE_MS = 48 * 36e5;
var RESET_MS = 36e5;
var PBKDF2_ITER = 1e5;
var json2 = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: {
  "content-type": "application/json",
  "access-control-allow-origin": "*",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer"
} });
var nowIso = () => (/* @__PURE__ */ new Date()).toISOString();
var base = (env) => (env.PUBLIC_BASE_URL || "").replace(/\/$/, "");
var ownerEmail = (env) => normEmail(env.OWNER_EMAIL || "alem.sultani786@gmail.com");
var ipOf = (req) => req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
var tablesReady = false;
async function ensureAuthTables(env) {
  if (tablesReady && !env.__testDb) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS admin_users(
     id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,name TEXT NOT NULL DEFAULT '',
     role TEXT NOT NULL DEFAULT 'editor',password_hash TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'active',failed_count INTEGER NOT NULL DEFAULT 0,
     locked_until TEXT,last_login_at TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS admin_sessions(
     token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,created_at TEXT NOT NULL,
     expires_at TEXT NOT NULL,last_seen_at TEXT NOT NULL,ip_hash TEXT,ua TEXT,revoked_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS admin_invites(
     token_hash TEXT PRIMARY KEY,email TEXT NOT NULL,role TEXT NOT NULL,kind TEXT NOT NULL DEFAULT 'invite',
     expires_at TEXT NOT NULL,used_at TEXT,created_by TEXT,created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS admin_audit(
     id INTEGER PRIMARY KEY AUTOINCREMENT,ts TEXT NOT NULL,user_id TEXT,email TEXT,
     action TEXT NOT NULL,detail TEXT,ip_hash TEXT)`,
    `CREATE TABLE IF NOT EXISTS admin_rate(
     key TEXT PRIMARY KEY,count INTEGER NOT NULL DEFAULT 0,window_start TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_admin_sessions_user ON admin_sessions(user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_admin_audit_ts ON admin_audit(ts)`
  ];
  for (const s of stmts) await env.DB.prepare(s).run();
  tablesReady = true;
}
async function audit(env, req, { user = null, email = null, action, detail = "" }) {
  try {
    await env.DB.prepare("INSERT INTO admin_audit (ts,user_id,email,action,detail,ip_hash) VALUES (?,?,?,?,?,?)").bind(
      nowIso(),
      user?.id || null,
      email || user?.email || null,
      action,
      String(detail).slice(0, 300),
      req ? await sha256Hex(ipOf(req)) : null
    ).run();
  } catch (e) {
  }
}
var b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
var fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function pbkdf2(password, salt, iter) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256);
  return new Uint8Array(bits);
}
async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const hash = await pbkdf2(password, salt, PBKDF2_ITER);
  return `pbkdf2$${PBKDF2_ITER}$${b64u(salt)}$${b64u(hash)}`;
}
async function verifyPassword(password, stored) {
  try {
    const [algo, iter, salt, hash] = String(stored || "").split("$");
    if (algo !== "pbkdf2") return false;
    const calc = await pbkdf2(password, fromB64u(salt), Math.min(1e5, Math.max(1e4, +iter || 0)));
    return timingSafeEqual(b64u(calc), hash);
  } catch (e) {
    return false;
  }
}
function passwordProblem(pw) {
  pw = String(pw || "");
  if (pw.length < 12) return "password_too_short";
  if (pw.length > 200) return "password_too_long";
  if (!/[a-zA-Z]/.test(pw) || !/[0-9]/.test(pw)) return "password_needs_letter_and_number";
  return null;
}
async function rateHit(env, key, limit, windowMs) {
  const now = Date.now();
  const row = await env.DB.prepare("SELECT * FROM admin_rate WHERE key=?").bind(key).first();
  if (!row || now - Date.parse(row.window_start) > windowMs) {
    await env.DB.prepare(`INSERT INTO admin_rate (key,count,window_start) VALUES (?,1,?)
      ON CONFLICT(key) DO UPDATE SET count=1,window_start=excluded.window_start`).bind(key, new Date(now).toISOString()).run();
    return { limited: false, count: 1 };
  }
  const count = row.count + 1;
  await env.DB.prepare("UPDATE admin_rate SET count=? WHERE key=?").bind(count, key).run();
  return { limited: count > limit, count, retryAfterSec: Math.ceil((windowMs - (now - Date.parse(row.window_start))) / 1e3) };
}
async function rateClear(env, key) {
  await env.DB.prepare("DELETE FROM admin_rate WHERE key=?").bind(key).run();
}
var publicUser = (u) => u ? {
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  status: u.status,
  permissions: PERMISSIONS[u.role] || [],
  lastLoginAt: u.last_login_at || null,
  createdAt: u.created_at
} : null;
async function createSession(env, req, user) {
  const token = newToken(), t = nowIso();
  await env.DB.prepare(`INSERT INTO admin_sessions
    (token_hash,user_id,created_at,expires_at,last_seen_at,ip_hash,ua) VALUES (?,?,?,?,?,?,?)`).bind(
    await sha256Hex(token),
    user.id,
    t,
    new Date(Date.now() + SESSION_MS).toISOString(),
    t,
    await sha256Hex(ipOf(req)),
    String(req.headers.get("user-agent") || "").slice(0, 160)
  ).run();
  return { token, expiresAt: new Date(Date.now() + SESSION_MS).toISOString() };
}
async function sessionUser(req, env) {
  await ensureAuthTables(env);
  const m = /^Bearer\s+([a-f0-9]{64})$/i.exec(req.headers.get("authorization") || "");
  if (!m) return null;
  const row = await env.DB.prepare(
    `SELECT s.token_hash,s.expires_at,s.revoked_at,u.* FROM admin_sessions s
     JOIN admin_users u ON u.id=s.user_id WHERE s.token_hash=?`
  ).bind(await sha256Hex(m[1].toLowerCase())).first();
  if (!row || row.revoked_at || row.expires_at < nowIso() || row.status !== "active") return null;
  if (Date.now() - Date.parse(row.last_seen_at || row.created_at) > 6e4)
    await env.DB.prepare("UPDATE admin_sessions SET last_seen_at=? WHERE token_hash=?").bind(nowIso(), row.token_hash).run().catch(() => {
    });
  return row;
}
async function requirePerm(req, env, perm) {
  const user = await sessionUser(req, env);
  if (!user) return { error: json2({ ok: false, error: "unauthorized" }, 401) };
  if (!can(user, perm)) return { error: json2({ ok: false, error: "forbidden" }, 403) };
  return { user };
}
async function revokeSessions(env, userId, exceptHash = null) {
  if (exceptHash) await env.DB.prepare(
    "UPDATE admin_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL AND token_hash<>?"
  ).bind(nowIso(), userId, exceptHash).run();
  else await env.DB.prepare(
    "UPDATE admin_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL"
  ).bind(nowIso(), userId).run();
}
async function makeLink(env, { email, role, kind, createdBy, ttlMs }) {
  const token = newToken();
  await env.DB.prepare(`INSERT INTO admin_invites
    (token_hash,email,role,kind,expires_at,created_by,created_at) VALUES (?,?,?,?,?,?,?)`).bind(
    await sha256Hex(token),
    email,
    role,
    kind,
    new Date(Date.now() + ttlMs).toISOString(),
    createdBy || null,
    nowIso()
  ).run();
  return { token, link: `${base(env)}/admin/accept/${token}` };
}
function extractInviteToken(value) {
  let v = String(value || "");
  try {
    v = decodeURIComponent(v);
  } catch (e) {
  }
  const m = v.match(/[a-f0-9]{64}/i);
  return m ? m[0].toLowerCase() : "";
}
async function mailLink(env, to, { link, token }, kind) {
  const fa = {
    bootstrap: ["\u0633\u0627\u062E\u062A \u062D\u0633\u0627\u0628 \u0645\u0627\u0644\u06A9 ScholarTips", "\u0628\u0631\u0627\u06CC \u0633\u0627\u062E\u062A \u062D\u0633\u0627\u0628 \u0645\u0627\u0644\u06A9 \u0648 \u062A\u0639\u06CC\u06CC\u0646 \u0631\u0645\u0632 \u062E\u0648\u062F\u062A\u0627\u0646 \u0631\u0648\u06CC \u0644\u06CC\u0646\u06A9 \u0632\u06CC\u0631 \u0628\u0632\u0646\u06CC\u062F. \u0627\u06CC\u0646 \u0644\u06CC\u0646\u06A9 \u06F4\u06F8 \u0633\u0627\u0639\u062A \u0627\u0639\u062A\u0628\u0627\u0631 \u062F\u0627\u0631\u062F \u0648 \u0641\u0642\u0637 \u06CC\u06A9 \u0628\u0627\u0631 \u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u062F. \u0627\u06AF\u0631 \u0634\u0645\u0627 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0646\u062F\u0627\u062F\u0647\u200C\u0627\u06CC\u062F\u060C \u0627\u06CC\u0646 \u0627\u06CC\u0645\u06CC\u0644 \u0631\u0627 \u0646\u0627\u062F\u06CC\u062F\u0647 \u0628\u06AF\u06CC\u0631\u06CC\u062F."],
    invite: ["\u062F\u0639\u0648\u062A \u0628\u0647 \u0645\u062F\u06CC\u0631\u06CC\u062A ScholarTips", "\u0634\u0645\u0627 \u0628\u0647 \u0628\u062E\u0634 \u0645\u062F\u06CC\u0631\u06CC\u062A ScholarTips \u062F\u0639\u0648\u062A \u0634\u062F\u0647\u200C\u0627\u06CC\u062F. \u0628\u0631\u0627\u06CC \u062A\u0639\u06CC\u06CC\u0646 \u0631\u0645\u0632 \u062D\u0633\u0627\u0628 \u062E\u0648\u062F\u062A\u0627\u0646 \u0631\u0648\u06CC \u0644\u06CC\u0646\u06A9 \u0632\u06CC\u0631 \u0628\u0632\u0646\u06CC\u062F. \u0627\u06CC\u0646 \u0644\u06CC\u0646\u06A9 \u06F4\u06F8 \u0633\u0627\u0639\u062A \u0627\u0639\u062A\u0628\u0627\u0631 \u062F\u0627\u0631\u062F \u0648 \u0641\u0642\u0637 \u06CC\u06A9 \u0628\u0627\u0631 \u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u062F."],
    reset: ["\u0628\u0627\u0632\u0646\u0634\u0627\u0646\u06CC \u0631\u0645\u0632 \u0645\u062F\u06CC\u0631\u06CC\u062A ScholarTips", "\u0628\u0631\u0627\u06CC \u062A\u0639\u06CC\u06CC\u0646 \u0631\u0645\u0632 \u062A\u0627\u0632\u0647 \u0631\u0648\u06CC \u0644\u06CC\u0646\u06A9 \u0632\u06CC\u0631 \u0628\u0632\u0646\u06CC\u062F. \u0627\u06CC\u0646 \u0644\u06CC\u0646\u06A9 \u06CC\u06A9 \u0633\u0627\u0639\u062A \u0627\u0639\u062A\u0628\u0627\u0631 \u062F\u0627\u0631\u062F \u0648 \u0641\u0642\u0637 \u06CC\u06A9 \u0628\u0627\u0631 \u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u062F. \u0627\u06AF\u0631 \u0634\u0645\u0627 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0646\u062F\u0627\u062F\u0647\u200C\u0627\u06CC\u062F\u060C \u0627\u06CC\u0646 \u0627\u06CC\u0645\u06CC\u0644 \u0631\u0627 \u0646\u0627\u062F\u06CC\u062F\u0647 \u0628\u06AF\u06CC\u0631\u06CC\u062F."]
  }[kind];
  return sendBrevoEmail(env, {
    to,
    subject: fa[0],
    text: `\u0633\u0644\u0627\u0645\u060C

${fa[1]}

${link}

\u0627\u06AF\u0631 \u0644\u06CC\u0646\u06A9 \u0628\u0627\u0632 \u0646\u0634\u062F \u06CC\u0627 \u062E\u0637\u0627\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u062F\u0627\u062F\u060C \u0627\u06CC\u0646 \u06A9\u062F \u06CC\u06A9\u200C\u0628\u0627\u0631\u0645\u0635\u0631\u0641 \u0631\u0627 \u062F\u0631 \u0635\u0641\u062D\u0647 \u062A\u0639\u06CC\u06CC\u0646 \u0631\u0645\u0632 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F:
${token}

\u0628\u0627 \u0627\u062D\u062A\u0631\u0627\u0645\u060C
\u0627\u0633\u06A9\u0627\u0644\u0631\u200C\u062A\u06CC\u067E\u0633`,
    html: `<!doctype html><html lang="fa" dir="rtl"><body dir="rtl" style="direction:rtl;text-align:right;font-family:Tahoma,Arial,sans-serif;color:#163b4e"><h2>${fa[0]}</h2><p style="line-height:1.9">${fa[1]}</p><p><a href="${link}" style="display:inline-block;background:#075f98;color:#fff;padding:12px 24px;border-radius:12px;text-decoration:none;font-weight:700">\u062A\u0639\u06CC\u06CC\u0646 \u0631\u0645\u0632</a></p><p style="line-height:1.9">\u0627\u06AF\u0631 \u0644\u06CC\u0646\u06A9 \u0628\u0627\u0632 \u0646\u0634\u062F \u06CC\u0627 \u062E\u0637\u0627\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u062F\u0627\u062F\u060C \u0627\u06CC\u0646 \u06A9\u062F \u06CC\u06A9\u200C\u0628\u0627\u0631\u0645\u0635\u0631\u0641 \u0631\u0627 \u062F\u0631 \u0635\u0641\u062D\u0647 \u062A\u0639\u06CC\u06CC\u0646 \u0631\u0645\u0632 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F:</p><p dir="ltr" style="direction:ltr;text-align:left;font-family:monospace;font-size:13px;word-break:break-all;background:#f4f8f9;border:1px solid #dfe6e6;border-radius:10px;padding:10px">${token}</p><p style="font-size:13px;color:#6b7f8a">ScholarTips \xB7 scholartips.eu</p></body></html>`
  });
}
var bodyJson = async (req) => {
  try {
    return await req.json();
  } catch (e) {
    return {};
  }
};
async function handleAdmin(req, env, url) {
  await ensureAuthTables(env);
  const path = url.pathname, method = req.method;
  if ((path === "/admin/accept" || path.startsWith("/admin/accept/")) && method === "GET") return acceptPage();
  if (path === "/admin/operator/status" && method === "GET") {
    const attempts = await rateHit(env, "operator-status:" + ipOf(req), 20, 36e5);
    if (attempts.limited) return json2({ ok: false, error: "rate_limited", retryAfterSec: attempts.retryAfterSec }, 429);
    const supplied = /^Bearer\s+(.+)$/.exec(req.headers.get("authorization") || "")?.[1] || "";
    if (!env.OWNER_BOOTSTRAP_SECRET || !timingSafeEqual(supplied, env.OWNER_BOOTSTRAP_SECRET)) {
      await audit(env, req, { action: "operator_status_denied" });
      return json2({ ok: false, error: "operator_disabled" }, 403);
    }
    const users = (await env.DB.prepare(
      "SELECT email,name,role,status,created_at,last_login_at,failed_count,locked_until FROM admin_users ORDER BY created_at"
    ).all()).results;
    const invites = (await env.DB.prepare(
      "SELECT kind,email,role,created_at,expires_at,used_at,created_by FROM admin_invites ORDER BY created_at DESC LIMIT 30"
    ).all()).results;
    const auditRows = (await env.DB.prepare(
      "SELECT ts,email,action,detail FROM admin_audit ORDER BY id DESC LIMIT 100"
    ).all()).results;
    await audit(env, req, { action: "operator_status_viewed" });
    return json2({ ok: true, users, invites, audit: auditRows });
  }
  if (path === "/admin/bootstrap/request" && method === "POST") {
    const attempts = await rateHit(env, "bootstrap-attempt:" + ipOf(req), 10, 36e5);
    if (attempts.limited) {
      await audit(env, req, { action: "bootstrap_request_rate_limited" });
      return json2({ ok: false, error: "rate_limited", retryAfterSec: attempts.retryAfterSec }, 429);
    }
    const supplied = /^Bearer\s+(.+)$/.exec(req.headers.get("authorization") || "")?.[1] || "";
    if (!env.OWNER_BOOTSTRAP_SECRET || !timingSafeEqual(supplied, env.OWNER_BOOTSTRAP_SECRET)) {
      await audit(env, req, { action: "bootstrap_request_denied" });
      return json2({ ok: false, error: "bootstrap_disabled" }, 403);
    }
    const { results } = await env.DB.prepare("SELECT COUNT(*) AS n FROM admin_users").all();
    if (results[0].n > 0) {
      await audit(env, req, { action: "bootstrap_request_closed" });
      return json2({ ok: false, error: "bootstrap_closed" }, 403);
    }
    const r = await rateHit(env, "bootstrap:" + ipOf(req), 3, 36e5);
    if (r.limited) {
      await audit(env, req, { action: "bootstrap_request_rate_limited" });
      return json2({ ok: false, error: "rate_limited", retryAfterSec: r.retryAfterSec }, 429);
    }
    const email = ownerEmail(env);
    const made = await makeLink(env, { email, role: "owner", kind: "bootstrap", ttlMs: INVITE_MS });
    const mail = await mailLink(env, email, made, "bootstrap");
    await audit(env, req, { email, action: "bootstrap_link_sent", detail: mail.ok ? "sent" : "mail_failed" });
    return json2({ ok: true, sent: !!mail.ok, hint: "setup link emailed to the owner address" });
  }
  if (path === "/admin/accept/check" && method === "POST") {
    const r = await rateHit(env, "accept-check:" + ipOf(req), 60, 36e5);
    if (r.limited) return json2({ ok: false, error: "rate_limited", retryAfterSec: r.retryAfterSec }, 429);
    const b = await bodyJson(req);
    const token = extractInviteToken(b.token);
    if (!token) return json2({ ok: false, error: "invalid_token" }, 400);
    const invite = await env.DB.prepare("SELECT * FROM admin_invites WHERE token_hash=?").bind(await sha256Hex(token)).first();
    const reason = !invite ? "not_found" : invite.used_at ? "used" : invite.expires_at < nowIso() ? "expired" : "";
    if (reason) {
      await audit(env, req, { email: invite?.email || null, action: "invite_check_failed", detail: reason });
      return json2({ ok: false, error: "invalid_or_expired_token", reason }, 400);
    }
    return json2({ ok: true, kind: invite.kind, role: invite.role, expiresAt: invite.expires_at });
  }
  if (path === "/admin/accept" && method === "POST") {
    const acceptRate = await rateHit(env, "accept:" + ipOf(req), 20, 36e5);
    if (acceptRate.limited) {
      await audit(env, req, { action: "invite_accept_rate_limited" });
      return json2({ ok: false, error: "rate_limited", retryAfterSec: acceptRate.retryAfterSec }, 429);
    }
    const b = await bodyJson(req);
    const token = extractInviteToken(b.token);
    if (!token) {
      await audit(env, req, { action: "invite_accept_failed", detail: "malformed" });
      return json2({ ok: false, error: "invalid_token" }, 400);
    }
    const pwProblem = passwordProblem(b.password);
    if (pwProblem) return json2({ ok: false, error: pwProblem }, 400);
    const invite = await env.DB.prepare("SELECT * FROM admin_invites WHERE token_hash=?").bind(await sha256Hex(token)).first();
    if (!invite || invite.used_at || invite.expires_at < nowIso()) {
      const reason = !invite ? "not_found" : invite.used_at ? "used" : "expired";
      await audit(env, req, { email: invite?.email || null, action: "invite_accept_failed", detail: reason });
      return json2({ ok: false, error: "invalid_or_expired_token", reason }, 400);
    }
    let hash;
    try {
      hash = await hashPassword(String(b.password));
    } catch (e) {
      await audit(env, req, { email: invite.email, action: "invite_accept_error", detail: "hash:" + (e?.name || "error") });
      return json2({ ok: false, error: "server_error" }, 500);
    }
    const claim = await env.DB.prepare(
      "UPDATE admin_invites SET used_at=? WHERE token_hash=? AND used_at IS NULL"
    ).bind(nowIso(), invite.token_hash).run();
    if (!claim.meta?.changes) return json2({ ok: false, error: "invalid_or_expired_token" }, 400);
    const t = nowIso();
    let user2;
    try {
      user2 = await env.DB.prepare("SELECT * FROM admin_users WHERE email=?").bind(invite.email).first();
      if (user2) {
        await env.DB.prepare("UPDATE admin_users SET password_hash=?,status=?,updated_at=?,failed_count=0,locked_until=NULL WHERE id=?").bind(hash, "active", t, user2.id).run();
        user2 = { ...user2, password_hash: hash, status: "active" };
        await revokeSessions(env, user2.id);
      } else {
        user2 = {
          id: crypto.randomUUID(),
          email: invite.email,
          name: String(b.name || "").trim().slice(0, 80),
          role: ROLES.includes(invite.role) ? invite.role : "editor",
          password_hash: hash,
          status: "active",
          created_at: t,
          last_login_at: null
        };
        await env.DB.prepare(`INSERT INTO admin_users
          (id,email,name,role,password_hash,status,created_at,updated_at) VALUES (?,?,?,?,?,'active',?,?)`).bind(user2.id, user2.email, user2.name, user2.role, hash, t, t).run();
      }
    } catch (e) {
      await env.DB.prepare("UPDATE admin_invites SET used_at=NULL WHERE token_hash=?").bind(invite.token_hash).run().catch(() => {
      });
      await audit(env, req, { email: invite.email, action: "invite_accept_error", detail: "db:" + (e?.name || "error") });
      return json2({ ok: false, error: "server_error" }, 500);
    }
    await audit(env, req, { user: user2, action: invite.kind === "reset" ? "password_reset" : "account_activated", detail: invite.kind });
    const session = await createSession(env, req, user2);
    return json2({ ok: true, user: publicUser(user2), sessionToken: session.token, expiresAt: session.expiresAt });
  }
  if (path === "/admin/login" && method === "POST") {
    const b = await bodyJson(req);
    const email = normEmail(b.email), password = String(b.password || "");
    const rateKey = "login:" + ipOf(req) + ":" + email;
    const r = await rateHit(env, rateKey, 6, 15 * 6e4);
    if (r.limited) {
      await audit(env, req, { email, action: "login_rate_limited" });
      return json2({ ok: false, error: "rate_limited", retryAfterSec: r.retryAfterSec }, 429);
    }
    const user2 = validEmail(email) ? await env.DB.prepare("SELECT * FROM admin_users WHERE email=?").bind(email).first() : null;
    const locked = user2?.locked_until && user2.locked_until > nowIso();
    const okPw = await verifyPassword(password, user2?.password_hash || "pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    if (!user2 || user2.status !== "active" || locked || !okPw) {
      if (user2 && user2.status === "active" && !locked) {
        const fails = (user2.failed_count || 0) + 1;
        const lockMs = fails >= 5 ? Math.min(36e5, 6e4 * Math.pow(2, fails - 5)) : 0;
        await env.DB.prepare("UPDATE admin_users SET failed_count=?,locked_until=?,updated_at=? WHERE id=?").bind(fails, lockMs ? new Date(Date.now() + lockMs).toISOString() : null, nowIso(), user2.id).run();
      }
      await audit(env, req, { email, action: "login_failed", detail: locked ? "locked" : "" });
      return json2({ ok: false, error: "invalid_credentials" }, 401);
    }
    await rateClear(env, rateKey);
    await env.DB.prepare("UPDATE admin_users SET failed_count=0,locked_until=NULL,last_login_at=?,updated_at=? WHERE id=?").bind(nowIso(), nowIso(), user2.id).run();
    await audit(env, req, { user: user2, action: "login" });
    const session = await createSession(env, req, user2);
    return json2({ ok: true, user: publicUser(user2), sessionToken: session.token, expiresAt: session.expiresAt });
  }
  if (path === "/admin/forgot" && method === "POST") {
    const b = await bodyJson(req);
    const email = normEmail(b.email);
    const r = await rateHit(env, "forgot-disabled:" + ipOf(req), 10, 36e5);
    await audit(env, req, {
      email: validEmail(email) ? email : null,
      action: r.limited ? "password_reset_public_rate_limited" : "password_reset_public_denied"
    });
    if (r.limited) return json2({ ok: false, error: "rate_limited", retryAfterSec: r.retryAfterSec }, 429);
    return json2({ ok: false, error: "password_reset_via_owner" }, 403);
  }
  const user = await sessionUser(req, env);
  if (path === "/admin/me" && method === "GET")
    return user ? json2({ ok: true, user: publicUser(user) }) : json2({ ok: false, error: "unauthorized" }, 401);
  if (!user) return json2({ ok: false, error: "unauthorized" }, 401);
  if (path === "/admin/logout" && method === "POST") {
    await env.DB.prepare("UPDATE admin_sessions SET revoked_at=? WHERE token_hash=?").bind(nowIso(), user.token_hash).run();
    await audit(env, req, { user, action: "logout" });
    return json2({ ok: true });
  }
  if (path === "/admin/change-password" && method === "POST") {
    const b = await bodyJson(req);
    if (!await verifyPassword(String(b.currentPassword || ""), user.password_hash))
      return json2({ ok: false, error: "invalid_credentials" }, 401);
    const pwProblem = passwordProblem(b.newPassword);
    if (pwProblem) return json2({ ok: false, error: pwProblem }, 400);
    await env.DB.prepare("UPDATE admin_users SET password_hash=?,updated_at=? WHERE id=?").bind(await hashPassword(String(b.newPassword)), nowIso(), user.id).run();
    await revokeSessions(env, user.id, user.token_hash);
    await audit(env, req, { user, action: "password_changed" });
    return json2({ ok: true });
  }
  if (path === "/admin/users" && method === "GET") {
    if (!can(user, "admins:manage")) return json2({ ok: false, error: "forbidden" }, 403);
    const { results } = await env.DB.prepare(
      "SELECT id,email,name,role,status,last_login_at,created_at FROM admin_users ORDER BY created_at"
    ).all();
    const { results: pending } = await env.DB.prepare(
      `SELECT email,role,kind,expires_at,created_at FROM admin_invites
       WHERE used_at IS NULL AND expires_at>? ORDER BY created_at DESC`
    ).bind(nowIso()).all();
    return json2({ ok: true, users: results.map((u) => publicUser(u)), pendingInvites: pending });
  }
  if (path === "/admin/invites" && method === "POST") {
    if (!can(user, "admins:manage")) return json2({ ok: false, error: "forbidden" }, 403);
    const inviteRate = await rateHit(env, "admin-mail:" + user.id + ":" + ipOf(req), 10, 36e5);
    if (inviteRate.limited) {
      await audit(env, req, { user, action: "admin_mail_rate_limited" });
      return json2({ ok: false, error: "rate_limited", retryAfterSec: inviteRate.retryAfterSec }, 429);
    }
    const b = await bodyJson(req);
    const email = normEmail(b.email);
    const role = ROLES.includes(b.role) ? b.role : "editor";
    if (!validEmail(email)) return json2({ ok: false, error: "invalid_email" }, 400);
    const existing = await env.DB.prepare("SELECT * FROM admin_users WHERE email=?").bind(email).first();
    if (existing) {
      if (existing.status !== "active") return json2({ ok: false, error: "admin_disabled" }, 409);
      const made2 = await makeLink(env, { email, role: existing.role, kind: "reset", createdBy: user.id, ttlMs: RESET_MS });
      const mail2 = await mailLink(env, email, made2, "reset");
      await audit(env, req, {
        user,
        action: "password_reset_link_sent_by_owner",
        detail: `${email} mail=${mail2.ok ? "sent" : "failed"}`
      });
      return json2({ ok: true, email, role: existing.role, reset: true, emailSent: !!mail2.ok, expiresInHours: 1 });
    }
    const made = await makeLink(env, { email, role, kind: "invite", createdBy: user.id, ttlMs: INVITE_MS });
    const mail = await mailLink(env, email, made, "invite");
    await audit(env, req, { user, action: "invite_sent", detail: `${email} role=${role} mail=${mail.ok ? "sent" : "failed"}` });
    return json2({ ok: true, email, role, emailSent: !!mail.ok, inviteLink: made.link, expiresInHours: 48 });
  }
  const userAction = /^\/admin\/users\/([a-zA-Z0-9-]+)\/(disable|enable|role|revoke-sessions)$/.exec(path);
  if (userAction && method === "POST") {
    if (!can(user, "admins:manage")) return json2({ ok: false, error: "forbidden" }, 403);
    const target = await env.DB.prepare("SELECT * FROM admin_users WHERE id=?").bind(userAction[1]).first();
    if (!target) return json2({ ok: false, error: "not_found" }, 404);
    const action = userAction[2];
    if (target.id === user.id && (action === "disable" || action === "role"))
      return json2({ ok: false, error: "cannot_modify_self" }, 400);
    if (action === "disable" || action === "role" && target.role === "owner") {
      const { results } = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM admin_users WHERE role='owner' AND status='active'"
      ).all();
      if (target.role === "owner" && results[0].n <= 1)
        return json2({ ok: false, error: "last_owner" }, 400);
    }
    if (action === "disable") {
      await env.DB.prepare("UPDATE admin_users SET status='disabled',updated_at=? WHERE id=?").bind(nowIso(), target.id).run();
      await revokeSessions(env, target.id);
    } else if (action === "enable") {
      await env.DB.prepare("UPDATE admin_users SET status='active',failed_count=0,locked_until=NULL,updated_at=? WHERE id=?").bind(nowIso(), target.id).run();
    } else if (action === "role") {
      const b = await bodyJson(req);
      if (!ROLES.includes(b.role)) return json2({ ok: false, error: "invalid_role" }, 400);
      await env.DB.prepare("UPDATE admin_users SET role=?,updated_at=? WHERE id=?").bind(b.role, nowIso(), target.id).run();
      await revokeSessions(env, target.id);
    } else await revokeSessions(env, target.id);
    await audit(env, req, { user, action: "admin_" + action, detail: target.email });
    return json2({ ok: true });
  }
  if (path === "/admin/audit" && method === "GET") {
    if (!can(user, "audit:view")) return json2({ ok: false, error: "forbidden" }, 403);
    const { results } = await env.DB.prepare(
      "SELECT ts,email,action,detail FROM admin_audit ORDER BY id DESC LIMIT 100"
    ).all();
    return json2({ ok: true, entries: results });
  }
  return json2({ ok: false, error: "not_found" }, 404);
}
function acceptPage() {
  const html = `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>ScholarTips Admin</title></head>
<body dir="rtl" style="direction:rtl;text-align:right;font-family:Tahoma,Arial,sans-serif;color:#163b4e;background:#f4f8f9;margin:0;padding:24px 12px">
<div style="max-width:440px;margin:auto;background:#fff;border-radius:20px;padding:28px 24px;border-top:6px solid #ef5b26">
<div style="font-size:22px;font-weight:800;color:#10364c">ScholarTips <span style="color:#ef5b26">\xB7</span> \u0645\u062F\u06CC\u0631\u06CC\u062A</div>
<h2 style="color:#10364c">\u062A\u0639\u06CC\u06CC\u0646 \u0631\u0645\u0632 \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631\u06CC\u062A</h2>
<p style="line-height:1.9">\u0631\u0645\u0632 \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F1\u06F2 \u062D\u0631\u0641 \u0648 \u0634\u0627\u0645\u0644 \u062D\u0631\u0641 \u0648 \u0639\u062F\u062F \u0628\u0627\u0634\u062F. \u0627\u06CC\u0646 \u0631\u0645\u0632 \u0631\u0627 \u0641\u0642\u0637 \u062E\u0648\u062F\u062A\u0627\u0646 \u0645\u06CC\u200C\u062F\u0627\u0646\u06CC\u062F\u061B \u0647\u06CC\u0686\u200C\u06A9\u0633 \u0627\u0632 ScholarTips \u0622\u0646 \u0631\u0627 \u0627\u0632 \u0634\u0645\u0627 \u0646\u0645\u06CC\u200C\u067E\u0631\u0633\u062F.</p>
<label>\u0646\u0627\u0645 \u0634\u0645\u0627<br><input id="name" autocomplete="name" style="width:100%;padding:12px;border:1px solid #c9d6dd;border-radius:12px;margin:6px 0 14px"></label>
<label>\u0631\u0645\u0632 \u062A\u0627\u0632\u0647<br><input id="pw" type="password" autocomplete="new-password" dir="ltr" style="width:100%;padding:12px;border:1px solid #c9d6dd;border-radius:12px;margin:6px 0 14px"></label>
<label>\u062A\u06A9\u0631\u0627\u0631 \u0631\u0645\u0632<br><input id="pw2" type="password" autocomplete="new-password" dir="ltr" style="width:100%;padding:12px;border:1px solid #c9d6dd;border-radius:12px;margin:6px 0 14px"></label>
<label>\u06A9\u062F \u06CC\u06A9\u200C\u0628\u0627\u0631\u0645\u0635\u0631\u0641 (\u0627\u06AF\u0631 \u0644\u06CC\u0646\u06A9 \u062E\u0637\u0627 \u062F\u0627\u062F\u060C \u06A9\u062F \u062F\u0627\u062E\u0644 \u0627\u06CC\u0645\u06CC\u0644 \u0631\u0627 \u0627\u06CC\u0646\u062C\u0627 \u0628\u0686\u0633\u0628\u0627\u0646\u06CC\u062F)<br><input id="code" dir="ltr" autocomplete="one-time-code" style="width:100%;padding:12px;border:1px solid #c9d6dd;border-radius:12px;margin:6px 0 14px;font-family:monospace;font-size:13px"></label>
<button id="go" type="button" style="width:100%;background:#075f98;color:#fff;border:0;padding:14px;border-radius:12px;font-weight:700;font-size:16px">\u0633\u0627\u062E\u062A \u062D\u0633\u0627\u0628 \u0648 \u0648\u0631\u0648\u062F</button>
<p id="msg" role="status" aria-live="polite" style="line-height:1.9;font-weight:700"></p></div>
<script>
function extractToken(v){try{v=decodeURIComponent(String(v||''));}catch(e){v=String(v||'');}
 var m=v.match(/[a-f0-9]{64}/i);return m?m[0].toLowerCase():'';}
var token=extractToken(location.href);
try{
 if(token)sessionStorage.setItem('st_admin_invite_token',token);
 else token=extractToken(sessionStorage.getItem('st_admin_invite_token')||'');
}catch(e){}
history.replaceState(null,'','/admin/accept');
var go=document.getElementById('go'),msg=document.getElementById('msg'),code=document.getElementById('code');
code.value=token;
function show(text,ok){msg.textContent=text;msg.style.color=ok?'#08783e':'#b42318';}
function currentToken(){return extractToken(code.value)||token;}
async function checkToken(){
 var t=currentToken();
 if(!t){show('\u062E\u0637\u0627: \u0644\u06CC\u0646\u06A9 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A. \u06A9\u062F \u06CC\u06A9\u200C\u0628\u0627\u0631\u0645\u0635\u0631\u0641 \u062F\u0627\u062E\u0644 \u062C\u062F\u06CC\u062F\u062A\u0631\u06CC\u0646 \u0627\u06CC\u0645\u06CC\u0644 \u0631\u0627 \u062F\u0631 \u062E\u0627\u0646\u0647 \u0628\u0627\u0644\u0627 \u0628\u0686\u0633\u0628\u0627\u0646\u06CC\u062F.');return false;}
 try{
  var r=await fetch('/admin/accept/check',{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({token:t})});
  var j={};try{j=await r.json();}catch(e){}
  if(r.ok&&j.ok){token=t;try{sessionStorage.setItem('st_admin_invite_token',t);}catch(e){}
   show('\u2705 \u0644\u06CC\u0646\u06A9 \u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A. \u0631\u0645\u0632 \u062E\u0648\u062F\u062A\u0627\u0646 \u0631\u0627 \u062A\u0639\u06CC\u06CC\u0646 \u06A9\u0646\u06CC\u062F.',true);return true;}
  show('\u062E\u0637\u0627: \u0627\u06CC\u0646 \u0644\u06CC\u0646\u06A9/\u06A9\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A \u06CC\u0627 \u0642\u0628\u0644\u0627\u064B \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0634\u062F\u0647 \u0627\u0633\u062A. \u06A9\u062F \u062F\u0627\u062E\u0644 \u062C\u062F\u06CC\u062F\u062A\u0631\u06CC\u0646 \u0627\u06CC\u0645\u06CC\u0644 \u0631\u0627 \u0628\u0686\u0633\u0628\u0627\u0646\u06CC\u062F \u06CC\u0627 \u0644\u06CC\u0646\u06A9 \u062A\u0627\u0632\u0647 \u0628\u062E\u0648\u0627\u0647\u06CC\u062F.');
  return false;
 }catch(e){show('\u062E\u0637\u0627\u06CC \u0634\u0628\u06A9\u0647 \u0647\u0646\u06AF\u0627\u0645 \u0628\u0631\u0631\u0633\u06CC \u0644\u06CC\u0646\u06A9\u061B \u0627\u06CC\u0646\u062A\u0631\u0646\u062A \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.');return false;}
}
code.addEventListener('change',checkToken);
checkToken();
async function submit(){
 var pw=document.getElementById('pw').value,pw2=document.getElementById('pw2').value;
 var t=currentToken();
 if(!t){show('\u062E\u0637\u0627: \u06A9\u062F \u06CC\u06A9\u200C\u0628\u0627\u0631\u0645\u0635\u0631\u0641 \u062F\u0627\u062E\u0644 \u0627\u06CC\u0645\u06CC\u0644 \u0631\u0627 \u062F\u0631 \u062E\u0627\u0646\u0647 \u06A9\u062F \u0628\u0686\u0633\u0628\u0627\u0646\u06CC\u062F.');return;}
 if(pw.length<12){show('\u062E\u0637\u0627: \u0631\u0645\u0632 \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F1\u06F2 \u062D\u0631\u0641 \u0628\u0627\u0634\u062F.');return;}
 if(!/[a-zA-Z]/.test(pw)||!/[0-9]/.test(pw)){show('\u062E\u0637\u0627: \u0631\u0645\u0632 \u0628\u0627\u06CC\u062F \u0647\u0645 \u062D\u0631\u0641 \u0648 \u0647\u0645 \u0639\u062F\u062F \u062F\u0627\u0634\u062A\u0647 \u0628\u0627\u0634\u062F.');return;}
 if(pw!==pw2){show('\u062E\u0637\u0627: \u062F\u0648 \u0631\u0645\u0632 \u06CC\u06A9\u0633\u0627\u0646 \u0646\u06CC\u0633\u062A\u0646\u062F.');return;}
 go.disabled=true;go.textContent='\u062F\u0631 \u062D\u0627\u0644 \u0633\u0627\u062E\u062A \u062D\u0633\u0627\u0628\u2026';show('\u062F\u0631 \u062D\u0627\u0644 \u0633\u0627\u062E\u062A \u062D\u0633\u0627\u0628\u2026',true);
 try{
  var r=await fetch('/admin/accept',{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({token:t,password:pw,name:document.getElementById('name').value})});
  var text=await r.text(),j={};try{j=JSON.parse(text);}catch(e){}
  if(r.ok&&j.ok){
   try{sessionStorage.removeItem('st_admin_invite_token');}catch(e){}
   go.textContent='\u062D\u0633\u0627\u0628 \u0633\u0627\u062E\u062A\u0647 \u0634\u062F \u2705';
   show('\u2705 \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0633\u0627\u062E\u062A\u0647 \u0634\u062F. \u062D\u0627\u0644\u0627 \u062F\u0631 \u0627\u067E ScholarTips \u0627\u0632 \u0628\u062E\u0634 \xAB\u0628\u06CC\u0634\u062A\u0631 \u2190 \u0645\u062F\u06CC\u0631\u06CC\u062A\xBB \u0628\u0627 \u0627\u06CC\u0645\u06CC\u0644 \u0648 \u0647\u0645\u06CC\u0646 \u0631\u0645\u0632 \u0648\u0627\u0631\u062F \u0634\u0648\u06CC\u062F.',true);
   return;
  }
  show('\u062E\u0637\u0627: '+(j.error==='password_too_short'?'\u0631\u0645\u0632 \u062D\u062F\u0627\u0642\u0644 \u06F1\u06F2 \u062D\u0631\u0641 \u0628\u0627\u0634\u062F.':
      j.error==='password_too_long'?'\u0631\u0645\u0632 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0637\u0648\u0644\u0627\u0646\u06CC \u0627\u0633\u062A.':
      j.error==='password_needs_letter_and_number'?'\u0631\u0645\u0632 \u0628\u0627\u06CC\u062F \u062D\u0631\u0641 \u0648 \u0639\u062F\u062F \u062F\u0627\u0634\u062A\u0647 \u0628\u0627\u0634\u062F.':
      j.error==='invalid_token'||j.error==='invalid_or_expired_token'?'\u0627\u06CC\u0646 \u0644\u06CC\u0646\u06A9/\u06A9\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A \u06CC\u0627 \u0642\u0628\u0644\u0627\u064B \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0634\u062F\u0647 \u0627\u0633\u062A. \u06A9\u062F \u062F\u0627\u062E\u0644 \u062C\u062F\u06CC\u062F\u062A\u0631\u06CC\u0646 \u0627\u06CC\u0645\u06CC\u0644 \u0631\u0627 \u0628\u0686\u0633\u0628\u0627\u0646\u06CC\u062F.':
      '\u062D\u0633\u0627\u0628 \u0633\u0627\u062E\u062A\u0647 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F.'));
 }catch(e){show('\u062E\u0637\u0627\u06CC \u0634\u0628\u06A9\u0647\u061B \u0627\u06CC\u0646\u062A\u0631\u0646\u062A \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u0648 \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F.');}
 go.disabled=false;go.textContent='\u0633\u0627\u062E\u062A \u062D\u0633\u0627\u0628 \u0648 \u0648\u0631\u0648\u062F';
}
go.onclick=submit;
document.addEventListener('keydown',function(e){if(e.key==='Enter'&&!go.disabled)submit();});
</script></body></html>`;
  return new Response(html, { headers: {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'"
  } });
}

// src/worker.js
var json3 = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
var page = (title, body, lang = "fa") => {
  const en = lang === "en", dir = en ? "ltr" : "rtl", align = en ? "left" : "right";
  return new Response(
    `<!doctype html><html lang="${en ? "en" : "fa"}" dir="${dir}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body dir="${dir}" style="direction:${dir};text-align:${align};font-family:Tahoma,Arial,sans-serif;color:#163b4e;max-width:560px;margin:40px auto;padding:20px"><h2 style="direction:${dir};text-align:${align};color:#10364c">${title}</h2><p style="direction:${dir};text-align:${align};line-height:1.9">${body}</p><p><a href="https://scholartips.eu">scholartips.eu</a></p></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8" } }
  );
};
var rowLang = (row) => {
  try {
    const p = JSON.parse(row.prefs_json || "{}");
    return (p.lang || p.language) === "en" ? "en" : "fa";
  } catch (e) {
    return "fa";
  }
};
var nowIso2 = () => (/* @__PURE__ */ new Date()).toISOString();
var base2 = (env) => (env.PUBLIC_BASE_URL || "").replace(/\/$/, "");
async function byManageToken(env, token) {
  if (!token) return null;
  const h = await sha256Hex(token);
  return env.DB.prepare("SELECT * FROM subscribers WHERE manage_token_hash=? OR unsubscribe_token_hash=?").bind(h, h).first();
}
async function handleSubscribe(req, env, deps = {}) {
  const sendEmail = deps.sendEmail || sendBrevoEmail;
  let body;
  try {
    body = await req.json();
  } catch (e) {
    return json3({ ok: false, error: "bad_json" }, 400);
  }
  const email = normEmail(body.email);
  if (!validEmail(email)) return json3({ ok: false, error: "invalid_email" }, 400);
  if (body.consent !== true) return json3({ ok: false, error: "consent_required", consentVersion: CONSENT_VERSION }, 400);
  const prefs = cleanPrefs(body.prefs || {});
  const existing = await env.DB.prepare("SELECT * FROM subscribers WHERE email=?").bind(email).first();
  if (existing && existing.status === "confirmed" && body.manageToken) {
    const mh = await sha256Hex(String(body.manageToken));
    if (mh === existing.manage_token_hash) {
      await env.DB.prepare("UPDATE subscribers SET prefs_json=?,updated_at=? WHERE id=?").bind(JSON.stringify(prefs), nowIso2(), existing.id).run();
      return json3({
        ok: true,
        status: "confirmed",
        alreadyConfirmed: true,
        emailSent: false,
        manageToken: String(body.manageToken),
        consentVersion: CONSENT_VERSION
      });
    }
  }
  const confirmToken = newToken(), manageToken = newToken();
  const id = crypto.randomUUID(), t = nowIso2();
  const expires = new Date(Date.now() + 48 * 36e5).toISOString();
  await env.DB.prepare(`INSERT INTO subscribers
    (id,email,status,prefs_json,confirm_token_hash,confirm_expires_at,manage_token_hash,consent_version,consent_at,created_at,updated_at)
    VALUES (?,?, 'pending', ?,?,?,?,?,?,?,?)
    ON CONFLICT(email) DO UPDATE SET status='pending',prefs_json=excluded.prefs_json,
      confirm_token_hash=excluded.confirm_token_hash,confirm_expires_at=excluded.confirm_expires_at,
      manage_token_hash=excluded.manage_token_hash,consent_version=excluded.consent_version,
      consent_at=excluded.consent_at,unsubscribed_at=NULL,updated_at=excluded.updated_at`).bind(
    id,
    email,
    JSON.stringify(prefs),
    await sha256Hex(confirmToken),
    expires,
    await sha256Hex(manageToken),
    CONSENT_VERSION,
    t,
    t,
    t
  ).run();
  const confirmUrl = `${base2(env)}/confirm?token=${confirmToken}&lang=${prefs.lang}`;
  const en = prefs.lang === "en";
  const freqFa = { daily: "\u0647\u0631 \u0631\u0648\u0632", weekly: "\u0647\u0631 \u0647\u0641\u062A\u0647", monthly: "\u0647\u0631 \u0645\u0627\u0647" }[prefs.frequency] || "\u0647\u0631 \u0631\u0648\u0632";
  const freqEn = { daily: "every day", weekly: "every week", monthly: "every month" }[prefs.frequency] || "every day";
  const mail = await sendWithRetry(() => sendEmail(env, {
    to: email,
    subject: en ? "Welcome to ScholarTips \u2014 please confirm your subscription" : "\u0628\u0647 \u0627\u0633\u06A9\u0627\u0644\u0631\u200C\u062A\u06CC\u067E\u0633 \u062E\u0648\u0634 \u0622\u0645\u062F\u06CC\u062F \u2014 \u0627\u0634\u062A\u0631\u0627\u06A9\u200C\u062A\u0627\u0646 \u0631\u0627 \u062A\u0627\u06CC\u06CC\u062F \u06A9\u0646\u06CC\u062F",
    text: en ? `Hello dear friend,

Welcome to ScholarTips! You asked to receive suitable scholarship opportunities ${freqEn}, chosen for your profile.

Please tap the link below to confirm your subscription:
${confirmUrl}

After confirmation, we will send you up to 5 suitable opportunities with match percentage, deadline and official link. If nothing suitable is found, we will not disturb you.

If you did not request this, simply ignore this email.

With warm wishes,
ScholarTips` : `\u0633\u0644\u0627\u0645 \u062F\u0648\u0633\u062A \u0639\u0632\u06CC\u0632\u060C

\u0628\u0647 \u0627\u0633\u06A9\u0627\u0644\u0631\u200C\u062A\u06CC\u067E\u0633 \u062E\u0648\u0634 \u0622\u0645\u062F\u06CC\u062F! \u0634\u0645\u0627 \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0627\u06CC\u062F \u0641\u0631\u0635\u062A\u200C\u0647\u0627\u06CC \u0645\u0646\u0627\u0633\u0628 \u0628\u0648\u0631\u0633\u06CC\u0647 \u0631\u0627 ${freqFa} \u0648 \u0628\u0631 \u0627\u0633\u0627\u0633 \u067E\u0631\u0648\u0641\u0627\u06CC\u0644\u200C\u062A\u0627\u0646 \u062F\u0631\u06CC\u0627\u0641\u062A \u06A9\u0646\u06CC\u062F.

\u0644\u0637\u0641\u0627 \u0628\u0631\u0627\u06CC \u062A\u0627\u06CC\u06CC\u062F \u0627\u0634\u062A\u0631\u0627\u06A9 \u0631\u0648\u06CC \u0644\u06CC\u0646\u06A9 \u0632\u06CC\u0631 \u0628\u0632\u0646\u06CC\u062F:
${confirmUrl}

\u0628\u0639\u062F \u0627\u0632 \u062A\u0627\u06CC\u06CC\u062F\u060C \u062D\u062F\u0627\u06A9\u062B\u0631 \u06F5 \u0641\u0631\u0635\u062A \u0645\u0646\u0627\u0633\u0628 \u0628\u0627 \u062F\u0631\u0635\u062F \u062A\u0646\u0627\u0633\u0628\u060C \u0645\u0647\u0644\u062A \u0648 \u0644\u06CC\u0646\u06A9 \u0631\u0633\u0645\u06CC \u0628\u0631\u0627\u06CC\u200C\u062A\u0627\u0646 \u0645\u06CC\u200C\u0641\u0631\u0633\u062A\u06CC\u0645. \u0627\u06AF\u0631 \u0641\u0631\u0635\u062A \u0645\u0646\u0627\u0633\u0628\u06CC \u067E\u06CC\u062F\u0627 \u0646\u0634\u0648\u062F\u060C \u0645\u0632\u0627\u062D\u0645\u200C\u062A\u0627\u0646 \u0646\u0645\u06CC\u200C\u0634\u0648\u06CC\u0645.

\u0627\u06AF\u0631 \u0634\u0645\u0627 \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u0627 \u0646\u062F\u0627\u062F\u0647\u200C\u0627\u06CC\u062F\u060C \u0627\u06CC\u0646 \u0627\u06CC\u0645\u06CC\u0644 \u0631\u0627 \u0646\u0627\u062F\u06CC\u062F\u0647 \u0628\u06AF\u06CC\u0631\u06CC\u062F.

\u0628\u0627 \u0622\u0631\u0632\u0648\u06CC \u0645\u0648\u0641\u0642\u06CC\u062A\u060C
\u0627\u0633\u06A9\u0627\u0644\u0631\u200C\u062A\u06CC\u067E\u0633`,
    html: `<!doctype html><html lang="${en ? "en" : "fa"}" dir="${en ? "ltr" : "rtl"}"><head><meta charset="utf-8"></head><body dir="${en ? "ltr" : "rtl"}" style="direction:${en ? "ltr" : "rtl"};text-align:${en ? "left" : "right"};font-family:Tahoma,Arial,sans-serif;color:#163b4e;background:#f4f8f9;margin:0;padding:24px 12px"><div dir="${en ? "ltr" : "rtl"}" lang="${en ? "en" : "fa"}" style="direction:${en ? "ltr" : "rtl"};text-align:${en ? "left" : "right"};unicode-bidi:embed;max-width:600px;margin:auto;background:#ffffff;border-radius:20px;padding:28px 24px;border-top:6px solid #ef5b26"><div style="text-align:${en ? "left" : "right"};font-size:22px;font-weight:800;color:#10364c">ScholarTips <span style="color:#ef5b26">\xB7</span> \u0627\u0633\u06A9\u0627\u0644\u0631\u200C\u062A\u06CC\u067E\u0633</div><h2 style="direction:${en ? "ltr" : "rtl"};text-align:${en ? "left" : "right"};color:#10364c">${en ? "Welcome, dear friend" : "\u062E\u0648\u0634 \u0622\u0645\u062F\u06CC\u062F\u060C \u062F\u0648\u0633\u062A \u0639\u0632\u06CC\u0632"}</h2><p style="direction:${en ? "ltr" : "rtl"};text-align:${en ? "left" : "right"};line-height:1.9">${en ? `You asked to receive suitable scholarship opportunities <b>${freqEn}</b>, chosen for your profile. Please confirm your subscription with the button below.` : `\u0634\u0645\u0627 \u062E\u0648\u0627\u0633\u062A\u0647\u200C\u0627\u06CC\u062F \u0641\u0631\u0635\u062A\u200C\u0647\u0627\u06CC \u0645\u0646\u0627\u0633\u0628 \u0628\u0648\u0631\u0633\u06CC\u0647 \u0631\u0627 <b>${freqFa}</b> \u0648 \u0628\u0631 \u0627\u0633\u0627\u0633 \u067E\u0631\u0648\u0641\u0627\u06CC\u0644\u200C\u062A\u0627\u0646 \u062F\u0631\u06CC\u0627\u0641\u062A \u06A9\u0646\u06CC\u062F. \u0644\u0637\u0641\u0627 \u0628\u0627 \u062F\u06A9\u0645\u0647 \u0632\u06CC\u0631 \u0627\u0634\u062A\u0631\u0627\u06A9\u200C\u062A\u0627\u0646 \u0631\u0627 \u062A\u0627\u06CC\u06CC\u062F \u06A9\u0646\u06CC\u062F.`}</p><p style="text-align:center;margin:24px 0"><a href="${confirmUrl}" style="display:inline-block;background:#075f98;color:#fff;padding:13px 26px;border-radius:12px;text-decoration:none;font-weight:700">${en ? "Confirm my subscription" : "\u062A\u0627\u06CC\u06CC\u062F \u0627\u0634\u062A\u0631\u0627\u06A9 \u0645\u0646"}</a></p><p style="direction:${en ? "ltr" : "rtl"};text-align:${en ? "left" : "right"};line-height:1.9">${en ? "After confirmation, we will send you up to 5 suitable opportunities with match percentage, deadline and official link. If nothing suitable is found, we will not disturb you." : "\u0628\u0639\u062F \u0627\u0632 \u062A\u0627\u06CC\u06CC\u062F\u060C \u062D\u062F\u0627\u06A9\u062B\u0631 \u06F5 \u0641\u0631\u0635\u062A \u0645\u0646\u0627\u0633\u0628 \u0628\u0627 \u062F\u0631\u0635\u062F \u062A\u0646\u0627\u0633\u0628\u060C \u0645\u0647\u0644\u062A \u0648 \u0644\u06CC\u0646\u06A9 \u0631\u0633\u0645\u06CC \u0628\u0631\u0627\u06CC\u200C\u062A\u0627\u0646 \u0645\u06CC\u200C\u0641\u0631\u0633\u062A\u06CC\u0645. \u0627\u06AF\u0631 \u0641\u0631\u0635\u062A \u0645\u0646\u0627\u0633\u0628\u06CC \u067E\u06CC\u062F\u0627 \u0646\u0634\u0648\u062F\u060C \u0645\u0632\u0627\u062D\u0645\u200C\u062A\u0627\u0646 \u0646\u0645\u06CC\u200C\u0634\u0648\u06CC\u0645."}</p><p style="direction:${en ? "ltr" : "rtl"};text-align:${en ? "left" : "right"};line-height:1.9">${en ? "With warm wishes,<br><b>ScholarTips</b>" : "\u0628\u0627 \u0622\u0631\u0632\u0648\u06CC \u0645\u0648\u0641\u0642\u06CC\u062A\u060C<br><b>\u0627\u0633\u06A9\u0627\u0644\u0631\u200C\u062A\u06CC\u067E\u0633</b>"}</p><p style="direction:${en ? "ltr" : "rtl"};text-align:${en ? "left" : "right"};font-size:13px;color:#6b7f8a">${en ? "If you did not request this, ignore this email." : "\u0627\u06AF\u0631 \u0634\u0645\u0627 \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u0627 \u0646\u062F\u0627\u062F\u0647\u200C\u0627\u06CC\u062F\u060C \u0627\u06CC\u0646 \u0627\u06CC\u0645\u06CC\u0644 \u0631\u0627 \u0646\u0627\u062F\u06CC\u062F\u0647 \u0628\u06AF\u06CC\u0631\u06CC\u062F."} \xB7 scholartips.eu</p></div></body></html>`
  }));
  return json3({
    ok: true,
    status: "pending_confirmation",
    emailSent: !!mail.ok,
    emailSkipped: !!mail.skipped,
    manageToken,
    consentVersion: CONSENT_VERSION
  });
}
async function handleConfirm(url, env) {
  const token = url.searchParams.get("token") || "";
  const h = await sha256Hex(token);
  const row = await env.DB.prepare("SELECT * FROM subscribers WHERE confirm_token_hash=?").bind(h).first();
  const lang = row ? rowLang(row) : url.searchParams.get("lang") === "en" ? "en" : "fa";
  if (row && row.status === "confirmed")
    return lang === "en" ? page("Your subscription is confirmed \u2705", "Welcome, dear friend! Your subscription is already active and suitable opportunities will be sent according to your settings.<br><br>With warm wishes,<br><b>ScholarTips</b>", "en") : page("\u0627\u0634\u062A\u0631\u0627\u06A9 \u0634\u0645\u0627 \u062A\u0627\u06CC\u06CC\u062F \u0634\u062F \u2705", "\u062E\u0648\u0634 \u0622\u0645\u062F\u06CC\u062F \u062F\u0648\u0633\u062A \u0639\u0632\u06CC\u0632! \u0627\u0634\u062A\u0631\u0627\u06A9 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A \u0648 \u0641\u0631\u0635\u062A\u200C\u0647\u0627\u06CC \u0645\u0646\u0627\u0633\u0628 \u0637\u0628\u0642 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A\u200C\u062A\u0627\u0646 \u0627\u0631\u0633\u0627\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F.<br><br>\u0628\u0627 \u0622\u0631\u0632\u0648\u06CC \u0645\u0648\u0641\u0642\u06CC\u062A\u060C<br><b>\u0627\u0633\u06A9\u0627\u0644\u0631\u200C\u062A\u06CC\u067E\u0633</b>", "fa");
  if (!row || row.status !== "pending" || row.confirm_expires_at && row.confirm_expires_at < nowIso2())
    return lang === "en" ? page("This link is not valid", "This confirmation link has expired or was already used. Please subscribe again from the app.", "en") : page("\u0644\u06CC\u0646\u06A9 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A", "\u0627\u06CC\u0646 \u0644\u06CC\u0646\u06A9 \u062A\u0627\u06CC\u06CC\u062F \u0645\u0646\u0642\u0636\u06CC \u0634\u062F\u0647 \u06CC\u0627 \u0642\u0628\u0644\u0627\u064B \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0634\u062F\u0647 \u0627\u0633\u062A. \u0627\u0632 \u0627\u067E \u062F\u0648\u0628\u0627\u0631\u0647 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0634\u062A\u0631\u0627\u06A9 \u0628\u062F\u0647\u06CC\u062F.", "fa");
  await env.DB.prepare("UPDATE subscribers SET status='confirmed',confirmed_at=?,updated_at=? WHERE id=?").bind(nowIso2(), nowIso2(), row.id).run();
  return lang === "en" ? page("Your subscription is confirmed \u2705", "Welcome, dear friend! From now on, suitable opportunities for your profile will be sent according to your settings. You can unsubscribe in every email and in the app.<br><br>With warm wishes,<br><b>ScholarTips</b>", "en") : page("\u0627\u0634\u062A\u0631\u0627\u06A9 \u0634\u0645\u0627 \u062A\u0627\u06CC\u06CC\u062F \u0634\u062F \u2705", "\u062E\u0648\u0634 \u0622\u0645\u062F\u06CC\u062F \u062F\u0648\u0633\u062A \u0639\u0632\u06CC\u0632! \u0627\u0632 \u0627\u06CC\u0646 \u067E\u0633 \u062E\u0644\u0627\u0635\u0647 \u0641\u0631\u0635\u062A\u200C\u0647\u0627\u06CC \u0645\u0646\u0627\u0633\u0628 \u067E\u0631\u0648\u0641\u0627\u06CC\u0644 \u0634\u0645\u0627 \u0637\u0628\u0642 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A\u200C\u062A\u0627\u0646 \u0627\u0631\u0633\u0627\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0644\u063A\u0648 \u0627\u0634\u062A\u0631\u0627\u06A9 \u062F\u0631 \u0647\u0631 \u0627\u06CC\u0645\u06CC\u0644 \u0648 \u062F\u0631 \u0627\u067E \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A.<br><br>\u0628\u0627 \u0622\u0631\u0632\u0648\u06CC \u0645\u0648\u0641\u0642\u06CC\u062A\u060C<br><b>\u0627\u0633\u06A9\u0627\u0644\u0631\u200C\u062A\u06CC\u067E\u0633</b>", "fa");
}
async function handleUnsubscribe(req, url, env) {
  let token = url.searchParams.get("token") || "";
  if (req.method === "POST") {
    try {
      token = (await req.json()).token || token;
    } catch (e) {
    }
  }
  const row = await byManageToken(env, token);
  const lang = row ? rowLang(row) : url.searchParams.get("lang") === "en" ? "en" : "fa";
  if (!row) return req.method === "POST" ? json3({ ok: false, error: "not_found" }, 404) : lang === "en" ? page("This link is not valid", "No subscription was found for this link.", "en") : page("\u0644\u06CC\u0646\u06A9 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A", "\u0627\u0634\u062A\u0631\u0627\u06A9\u06CC \u0628\u0627 \u0627\u06CC\u0646 \u0644\u06CC\u0646\u06A9 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.", "fa");
  await env.DB.prepare("UPDATE subscribers SET status='unsubscribed',unsubscribed_at=?,updated_at=? WHERE id=?").bind(nowIso2(), nowIso2(), row.id).run();
  await env.DB.prepare("DELETE FROM push_tokens WHERE subscriber_id=?").bind(row.id).run();
  return req.method === "POST" ? json3({ ok: true, status: "unsubscribed" }) : lang === "en" ? page("Subscription cancelled", "Your subscription has been cancelled and no more digests will be sent. You can activate it again in the app any time.<br><br>With warm wishes,<br><b>ScholarTips</b>", "en") : page("\u0627\u0634\u062A\u0631\u0627\u06A9 \u0644\u063A\u0648 \u0634\u062F", "\u0627\u0634\u062A\u0631\u0627\u06A9 \u0634\u0645\u0627 \u0644\u063A\u0648 \u0634\u062F \u0648 \u062F\u06CC\u06AF\u0631 \u062E\u0644\u0627\u0635\u0647\u200C\u0627\u06CC \u0628\u0631\u0627\u06CC\u200C\u062A\u0627\u0646 \u0627\u0631\u0633\u0627\u0644 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F. \u0647\u0631 \u0648\u0642\u062A \u062E\u0648\u0627\u0633\u062A\u06CC\u062F\u060C \u062F\u0631 \u0627\u067E \u062F\u0648\u0628\u0627\u0631\u0647 \u0641\u0639\u0627\u0644\u0634 \u06A9\u0646\u06CC\u062F.<br><br>\u0628\u0627 \u0622\u0631\u0632\u0648\u06CC \u0645\u0648\u0641\u0642\u06CC\u062A\u060C<br><b>\u0627\u0633\u06A9\u0627\u0644\u0631\u200C\u062A\u06CC\u067E\u0633</b>", "fa");
}
async function handlePreferences(req, url, env) {
  const row = await byManageToken(env, url.searchParams.get("token") || "");
  if (!row) return json3({ ok: false, error: "not_found" }, 404);
  if (req.method === "GET") {
    const { results: tokens } = await env.DB.prepare("SELECT device_token FROM push_tokens WHERE subscriber_id=?").bind(row.id).all();
    const { results: logs } = await env.DB.prepare("SELECT day,channel,ok,detail,created_at FROM sent_log WHERE subscriber_id=? ORDER BY id DESC LIMIT 6").bind(row.id).all();
    return json3({
      ok: true,
      status: row.status,
      email: row.email,
      prefs: JSON.parse(row.prefs_json),
      lastSentDay: row.last_sent_day || null,
      pushRegistered: tokens.length > 0,
      pushDevices: tokens.length,
      recentSends: logs,
      serverTime: nowIso2(),
      cronMinute: 7
    });
  }
  let body;
  try {
    body = await req.json();
  } catch (e) {
    return json3({ ok: false, error: "bad_json" }, 400);
  }
  const prefs = cleanPrefs(body.prefs || body);
  await env.DB.prepare("UPDATE subscribers SET prefs_json=?,updated_at=? WHERE id=?").bind(JSON.stringify(prefs), nowIso2(), row.id).run();
  return json3({ ok: true, prefs });
}
async function handlePushToken(req, env) {
  let body;
  try {
    body = await req.json();
  } catch (e) {
    return json3({ ok: false, error: "bad_json" }, 400);
  }
  const row = await byManageToken(env, body.token || "");
  if (!row) return json3({ ok: false, error: "not_found" }, 404);
  const deviceToken = String(body.deviceToken || "");
  if (deviceToken.length < 20) return json3({ ok: false, error: "invalid_device_token" }, 400);
  await env.DB.prepare(`INSERT INTO push_tokens (device_token,subscriber_id,platform,created_at,updated_at)
    VALUES (?,?,?,?,?) ON CONFLICT(device_token) DO UPDATE SET subscriber_id=excluded.subscriber_id,updated_at=excluded.updated_at`).bind(deviceToken, row.id, String(body.platform || "android").slice(0, 20), nowIso2(), nowIso2()).run();
  return json3({ ok: true });
}
async function runDaily(env, deps = {}) {
  const fetchFn = deps.fetchFn || fetch, sendEmail = deps.sendEmail || sendBrevoEmail, sendPush = deps.sendPush || sendFcmPush;
  const now = deps.now || /* @__PURE__ */ new Date();
  const feedUrl = env.FEED_URL || "https://raw.githubusercontent.com/sultani1993/scholartips-app/main/feed.json";
  const feed = await (await fetchFn(feedUrl)).json();
  const items = feed.items || [];
  const { results: subscribers } = await env.DB.prepare("SELECT * FROM subscribers WHERE status='confirmed'").all();
  let sent = 0, skipped = 0, failed = 0, retried = 0, noSuitable = 0;
  const logSend = async (row, day, channel, slugs, r) => env.DB.prepare(
    `INSERT INTO sent_log (subscriber_id,day,channel,slugs_json,ok,detail,created_at)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(subscriber_id,day,channel) DO UPDATE SET
       slugs_json=excluded.slugs_json,ok=excluded.ok,detail=excluded.detail,created_at=excluded.created_at`
  ).bind(row.id, day, channel, JSON.stringify(slugs), r.ok ? 1 : 0, String(r.detail || "").slice(0, 300), nowIso2()).run();
  for (const row of subscribers) {
    const prefs = cleanPrefs(JSON.parse(row.prefs_json));
    const day = isDue(prefs, now, row.last_sent_day);
    if (!day) {
      skipped++;
      continue;
    }
    const { results: log } = await env.DB.prepare(
      "SELECT day,channel,slugs_json,ok FROM sent_log WHERE subscriber_id=?"
    ).bind(row.id).all();
    const todayLog = log.filter((l) => l.day === day);
    const doneToday = new Set(todayLog.filter((l) => l.ok).map((l) => l.channel));
    const wanted = ["email", "push"].filter((c) => prefs.channel === "both" || prefs.channel === c);
    const pending = wanted.filter((c) => !doneToday.has(c));
    if (!pending.length) {
      await env.DB.prepare("UPDATE subscribers SET last_sent_day=?,updated_at=? WHERE id=?").bind(day, nowIso2(), row.id).run();
      skipped++;
      continue;
    }
    if (todayLog.length) retried++;
    const sentSlugs = new Set(log.filter((l) => l.ok).flatMap((l) => JSON.parse(l.slugs_json)));
    let rows = buildDigest(items, prefs, { now, sentSlugs });
    const failedToday = todayLog.find((l) => !l.ok && pending.includes(l.channel));
    if (failedToday) {
      const bySlug = new Map(items.map((it) => [it.slug, it]));
      const retryRows = JSON.parse(failedToday.slugs_json).map((slug) => bySlug.get(slug)).filter(Boolean).map((item) => ({ item, ...scoreItem(item, prefs.profile, now) }));
      if (retryRows.length) rows = retryRows;
    }
    if (!rows.length) {
      skipped++;
      noSuitable++;
      continue;
    }
    const unsubscribeToken = await sha256Hex("unsubscribe:" + row.manage_token_hash);
    await env.DB.prepare("UPDATE subscribers SET unsubscribe_token_hash=? WHERE id=?").bind(await sha256Hex(unsubscribeToken), row.id).run();
    const content = digestContent(rows, prefs, { unsubscribeUrl: `${base2(env)}/unsubscribe?token=${unsubscribeToken}&lang=${prefs.lang}`, date: now });
    const slugs = rows.map((r) => r.item.slug);
    const results = {};
    if (pending.includes("email")) {
      const r = await sendWithRetry(() => sendEmail(env, { to: row.email, subject: content.subject, text: content.text, html: content.html }));
      results.email = r;
      await logSend(row, day, "email", slugs, r);
      if (!r.ok && !r.skipped) failed++;
    }
    if (pending.includes("push")) {
      const { results: tokens } = await env.DB.prepare("SELECT device_token FROM push_tokens WHERE subscriber_id=?").bind(row.id).all();
      let pushOk = false, detail = tokens.length ? "" : "no_device_token", status = null;
      for (const t of tokens) {
        const r2 = await sendWithRetry(() => sendPush(env, {
          deviceToken: t.device_token,
          title: content.pushTitle,
          body: content.pushBody,
          data: { day, slug: rows[0]?.item?.slug || "", open: "notifications" }
        }));
        pushOk = pushOk || r2.ok;
        detail = r2.detail || detail;
        status = r2.status || status;
        if (!r2.ok && /UNREGISTERED|not-registered|invalid.*token|404/i.test(String(r2.detail || "") + " " + String(r2.status || "")))
          await env.DB.prepare("DELETE FROM push_tokens WHERE device_token=?").bind(t.device_token).run();
      }
      const r = { ok: pushOk, detail, status };
      results.push = r;
      await logSend(row, day, "push", slugs, r);
      if (!r.ok) failed++;
    }
    const allDone = wanted.every((c) => doneToday.has(c) || results[c]?.ok);
    if (allDone) {
      sent++;
      await env.DB.prepare("UPDATE subscribers SET last_sent_day=?,updated_at=? WHERE id=?").bind(day, nowIso2(), row.id).run();
    }
  }
  return { ok: true, subscribers: subscribers.length, sent, skipped, failed, retried, noSuitable };
}
var worker_default = {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type,authorization", "access-control-allow-methods": "GET,POST,OPTIONS" } });
    if (url.pathname === "/health") return json3({
      ok: true,
      service: "scholartips-subscription",
      emailConfigured: !!(env.BREVO_API_KEY && env.SENDER_EMAIL),
      pushConfigured: !!env.FCM_SERVICE_ACCOUNT_JSON,
      podcastUploadConfigured: !!env.GITHUB_TOKEN,
      adminAccounts: true
    });
    if (url.pathname === "/subscribe" && req.method === "POST") return handleSubscribe(req, env);
    if (url.pathname === "/confirm") return handleConfirm(url, env);
    if (url.pathname === "/unsubscribe") return handleUnsubscribe(req, url, env);
    if (url.pathname === "/preferences") return handlePreferences(req, url, env);
    if (url.pathname === "/push-token" && req.method === "POST") return handlePushToken(req, env);
    if (url.pathname.startsWith("/admin/")) return handleAdmin(req, env, url);
    if (url.pathname === "/podcast-upload" && req.method === "POST") {
      const auth = await requirePerm(req, env, "podcast:upload");
      if (auth.error) return auth.error;
      const res = await handlePodcastUpload(req, env);
      await audit(env, req, { user: auth.user, action: "podcast_upload", detail: "status=" + res.status });
      return res;
    }
    if (url.pathname === "/run-daily" && req.method === "POST") {
      if (!env.ADMIN_TOKEN || req.headers.get("authorization") !== `Bearer ${env.ADMIN_TOKEN}`)
        return json3({ ok: false, error: "unauthorized" }, 401);
      return json3(await runDaily(env));
    }
    return json3({ ok: false, error: "not_found" }, 404);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runDaily(env));
  }
};
export {
  worker_default as default,
  handleConfirm,
  handlePreferences,
  handlePushToken,
  handleSubscribe,
  handleUnsubscribe,
  runDaily
};
