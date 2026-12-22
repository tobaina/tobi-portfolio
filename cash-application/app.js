import { CASES } from "./fixtures.js";
import { money, erpContact, erpInvoice, archiveName, claimedLines } from "./adapters.js";
import { STATUS, HOUR, initial, find, view, act, requestInfo, evidenceFor, replyIsInstruction, REQUESTABLE, sheetRow } from "./rules.js";
import { FLOWS } from "./map.js";

const $ = s => document.querySelector(s), esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const KEY = "cash-application-demo-1";
const FILTERS = [["all", "All"], ["backup", "Needs proof"], ["ready", "Ready"], ["hold", "On hold"], ["specialist", "Specialist"], ["posting", "Posting"], ["stopped", "Stopped"], ["done", "Done"], ["excluded", "Excluded"]];
const freshUi = () => ({ flow: "current", step: 3, id: "P-001", filter: "all", q: "", tab: "proof", read: {}, guide: false, said: "" });
let S = initial(CASES), U = freshUi();
try { const k = JSON.parse(sessionStorage.getItem(KEY)); if (k?.S?.work && k.U) { S = { ...k.S, cases: CASES }; U = { ...U, ...k.U }; } } catch {}
const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify({ S: { ...S, cases: undefined }, U })); } catch {} };
const when = t => new Date(t).toLocaleString("en-CA", { timeZone: "America/Toronto", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const date = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-CA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const ICON = { ok: "✓", no: "!", wait: "…" };
const btn = (a, label, c = "", x = "") => `<button type="button" class="${c}" data-a="${a}" ${x}>${label}</button>`;

/* ---------- process map ---------- */
function drawMap() {
  const f = FLOWS[U.flow];
  document.querySelectorAll("[data-flow]").forEach(b => { b.setAttribute("aria-selected", b.dataset.flow === U.flow); b.tabIndex = b.dataset.flow === U.flow ? 0 : -1; });
  const box = (s, i) => `<button type="button" class="step ${s[0].toLowerCase()}" style="grid-area:s${i + 1}" data-step="${i}" aria-pressed="${U.step === i}"><small>${i + 1}. ${s[0]}</small><b>${s[1]}</b><span>${s[2]}</span></button>`;
  const arrow = (n, d) => `<i class="arr ${d}" style="grid-area:a${n}" aria-hidden="true"></i>`;
  const s = f.steps.map(box);
  $("#map").innerHTML = s[0] + arrow(1, "r") + s[1] + arrow(2, "r") + s[2] + arrow(3, "r") + s[3]
    + `<div class="loop" style="grid-area:lp"><b>No proof</b><span>Ask the collector. Follow up after 24 to 48 hours. Check the reply, then search again.</span></div><i class="arr u" style="grid-area:up" aria-hidden="true"></i><i class="arr d warn" style="grid-area:dn" aria-hidden="true"></i>`
    + `<div class="handoff" style="grid-area:nt"><b>${f.note[0]}</b><span>${f.note[1]}</span></div><div class="yes"><span>Proof found</span></div>`
    + s[4] + arrow(5, "l") + s[5] + arrow(6, "l") + s[6] + arrow(7, "l") + s[7];
  const d = f.steps[U.step];
  $("#stepinfo").innerHTML = `<h3>${U.step + 1}. ${d[1]}</h3><p class="own">${d[0] === "Control" ? "Control point" : "Done by " + (d[0] === "Assistant" ? "the assistant" : d[0].toLowerCase())}</p><dl>${Object.entries(d[3]).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
  $("#count").textContent = U.flow === "current" ? "Today, people do every step by hand." : `The assistant takes on the sorting and searching. A person still checks and enters every receipt.`;
}

/* ---------- guided example: P-001 from blocked to reconciled ---------- */
const w1 = () => S.work["P-001"], GUIDE = [
  ["The bank received CAD 12,450.00. One open invoice is for exactly that amount. It looks finished, but nobody has said what the payment is for, so the receipt is locked.", "Draft a request", () => go({ type: "draft", id: "P-001" }), () => w1().request],
  ["The assistant found the collector and wrote the request. A person decides to send it.", "Send the request", () => go({ type: "send", id: "P-001" }), () => w1().request?.sentAt],
  ["A day passes. The request is now due for follow up.", "Move 24 hours ahead", () => go({ type: "advance", hours: 24 }), () => w1().replies.length || S.clock - (w1().request?.sentAt || S.clock) >= 24 * HOUR],
  ["The collector answers.", "Read the first reply", () => { U.tab = "proof"; go({ type: "reply", id: "P-001", kind: "vague" }); }, () => w1().replies.length],
  ["“Looking into it” is not proof. The receipt is still locked.", "Read the second reply", () => { U.tab = "proof"; go({ type: "reply", id: "P-001", kind: "valid" }); }, () => w1().replies.some(r => r.kind === "valid")],
  ["This reply names the customer, invoice, currency and amount. A person confirms it, then every check runs again.", "Confirm the proof", () => go({ type: "confirmReply", id: "P-001" }), () => w1().replies.some(r => r.confirmed)],
  ["Now every check passes. A finance specialist enters the receipt.", "Enter the receipt", () => { U.tab = "receipt"; go({ type: "enter", id: "P-001", confirmed: true }); }, () => w1().receipt],
  ["The whole email thread is filed under the batch number.", "File the email", () => { U.tab = "receipt"; go({ type: "archive", id: "P-001" }); }, () => w1().archived],
  ["The last check is the next morning, after the ERP has posted.", "Run the overnight check", () => { U.tab = "history"; go({ type: "overnight", id: "P-001" }); }, () => w1().posted]
];
const guideAt = () => { const i = GUIDE.findIndex(g => !g[3]()); return i < 0 ? GUIDE.length : i; };
function drawGuide() {
  const el = $("#guide"); el.hidden = !U.guide; if (!U.guide) return;
  const i = guideAt(), n = GUIDE.length;
  el.innerHTML = i === n ? `<p><b>Done.</b> The payment was blocked, proved, entered once, filed and reconciled. Every step is in the history.</p><div class="bar">${btn("reset", "Start again")}${btn("explore", "Explore the other payments", "go")}</div>`
    : `<small>Step ${i + 1} of ${n}</small><p>${GUIDE[i][0]}</p><div class="bar">${btn("next", GUIDE[i][1], "go")}${btn("explore", "Leave the guide", "plain")}</div><span class="prog"><i style="width:${i / n * 100}%"></i></span>`;
}

/* ---------- review workspace ---------- */
const groupOf = id => STATUS[view(S, id).status][1];
function drawQueue() {
  const g = Object.fromEntries(CASES.map(p => [p.id, groupOf(p.id)])), q = U.q.trim().toLowerCase();
  $("#filters").innerHTML = FILTERS.map(([k, l]) => { const n = k === "all" ? CASES.length : CASES.filter(p => g[p.id] === k).length; return n || k === U.filter ? `<button type="button" data-filter="${k}" aria-pressed="${U.filter === k}">${l} <b>${n}</b></button>` : ""; }).join("");
  const list = CASES.filter(p => (U.filter === "all" || g[p.id] === U.filter) && (!q || (p.customer + p.id + p.invoice).toLowerCase().includes(q)));
  $("#queue").innerHTML = list.map(p => `<li><button type="button" data-id="${p.id}" aria-current="${p.id === U.id}"><b>${esc(p.customer)}</b><span class="amt">${money(p.creditCents || -p.debitCents, p.currency)}</span><span class="st ${g[p.id]}">${STATUS[view(S, p.id).status][0]}</span></button></li>`).join("") || `<li class="none">No payment fits. Clear the search or choose All.</li>`;
  $("#scope").innerHTML = ["CAD", "USD"].map(c => { const a = CASES.filter(p => p.currency === c && g[p.id] !== "excluded"); return `<span><b>${money(a.reduce((t, p) => t + p.creditCents, 0), c)}</b> in scope, ${a.length} ${a.length === 1 ? "payment" : "payments"}</span>`; }).join("");
  $("#clock").textContent = when(S.clock);
}
function docCard(p, d, i) {
  const read = U.read[p.id], m = (k, v) => `<mark class="${read ? "on" : ""}" style="--n:${k}">${v}</mark>`;
  if (!d.readable) return `<div class="doc bad"><small>Scanned attachment, ${d.ref}</small><p class="blur" aria-hidden="true">▒▒▒▒ ▒▒▒ ▒▒▒▒▒▒<br>▒▒▒▒▒▒ ▒▒ ▒▒▒▒</p><p>This scan cannot be read. Nothing was extracted.</p></div>`;
  return `<div class="doc"><small>${esc(d.type)}${d.type === "PDF" || d.type === "Excel" ? " attachment" : ""}, ${d.ref}. Received ${date(d.received)}</small><p>From ${esc(d.from)}<br>Payment from ${m(0, esc(d.customer))}${d.promised !== d.received ? `<br>Funds date ${m(1, date(d.promised))}` : ""}</p><table><tbody>${d.lines.map((l, k) => `<tr><td>${m(2 + k, "Invoice " + l[0])}</td><td>${m(2 + k, money(l[1], d.currency))}</td></tr>`).join("")}${d.claimedCreditCents ? `<tr><td>${m(4, "Less credit")}</td><td>${m(4, money(-d.claimedCreditCents, d.currency))}</td></tr>` : ""}${d.gl ? `<tr><td>${m(4, "GL code")}</td><td>${m(4, esc(d.gl))}</td></tr>` : ""}</tbody></table></div>`;
}
function proofTab(p, w, v) {
  const e = evidenceFor(p, w, S.clock), ask = w.request, r = requestInfo(S, p.id), docs = !e || e.source === "Collector instruction" ? [] : e.docs || (e.doc ? [e.doc] : []);
  let h = "";
  if (docs.length) h += `<div class="docs">${docs.map((d, i) => docCard(p, d, i)).join("")}</div>${docs.some(d => d.readable) ? (U.read[p.id] ? `<p class="sim">Simulated reading. The highlighted values were compared with the ERP.</p>` : `<div class="bar">${btn("read", "Read the document")}</div><p class="sim">Simulated. No AI service is called.</p>`) : ""}`;
  else if (!ask) h += `<p>No remittance was found for this payment.</p>`;
  if (e?.search) h += `<details><summary>How the search widened</summary><ol class="trail">${e.search.trail.map(t => `<li class="${t.hits ? "hit" : ""}"><b>${t.days === Infinity || t.days === null ? "All dates" : t.days + " days"}</b>${t.hits ? t.hits + " found" : "None"}</li>`).join("")}</ol>${e.search.byPromise ? `<p>The email arrived on ${date(e.doc.received)}, long before the money. It was found by the date the customer promised to pay.</p>` : ""}</details>`;
  if (ask) {
    h += `<div class="thread"><div class="msg out"><small>To ${esc(ask.to)}${ask.sentAt ? ", " + when(ask.sentAt) : ", draft"}</small><p>Please send the remittance or written confirmation for ${esc(p.customer)}, ${money(p.creditCents, p.currency)}, received ${date(p.date)}.</p></div>${ask.remindedAt ? `<div class="msg out"><small>Reminder, ${when(ask.remindedAt)}</small><p>Following up on the request above.</p></div>` : ""}${w.replies.map(x => `<div class="msg"><small>From ${esc(x.from)}, ${when(x.at)}</small><p>${esc(x.body)}</p><b class="${x.confirmed ? "good" : replyIsInstruction(p, x) ? "" : "warn"}">${x.confirmed ? "✓ Confirmed as proof" : replyIsInstruction(p, x) ? "Names the customer, invoice, currency and amount" : "! Not proof. No customer, invoice or amount"}</b></div>`).join("")}</div>`;
    const has = k => w.replies.some(x => x.kind === k);
    if (!ask.sentAt) h += `<p class="sim">Collector found by searching the address book for ${esc(erpContact(p).search)}. Nothing is sent until you click.</p><div class="bar">${btn("send", "Send the request", "go")}</div>`;
    else if (!w.replies.some(x => x.confirmed)) h += `${r.due ? `<p class="warn"><b>! Follow up is due.</b> ${r.hours} hours without a reply.</p>` : ""}<div class="bar">${w.replies.some(x => replyIsInstruction(p, x)) ? btn("confirmReply", "Confirm this as proof", "go") : ""}${!has("vague") && !has("valid") ? btn("vague", "Simulate a vague reply") : ""}${!has("valid") ? btn("valid", "Simulate a clear reply") : ""}${r.canRemind ? btn("remind", "Send a reminder") : ""}</div>`;
  }
  return h;
}
function receiptTab(p, w) {
  const r = w.receipt; if (!r) return `<p>No receipt yet. It can be entered once every check passes.</p>`;
  const x = sheetRow(p, w), a = archiveName(p, r);
  return `<dl class="rec"><div><dt>ERP batch</dt><dd>${r.batch}</dd></div><div><dt>Amount</dt><dd>${money(r.amountCents, p.currency)}</dd></div><div><dt>Applied on</dt><dd>${date(r.appliedOn)}</dd></div><div><dt>Email folder</dt><dd>${w.folder}</dd></div></dl><p class="file"><small>Archive file${w.archived ? "" : ", not filed yet"}</small>${esc(a)}</p><details><summary>Tracking sheet entry</summary><div class="scroll"><table class="sheet"><thead><tr><th>Batch</th><th>Customer</th><th>Applied</th><th>Comment</th></tr></thead><tbody><tr><td>${x.batch}</td><td>${esc(x.customer)}</td><td>${x.applied}</td><td>${esc(x.comment)}</td></tr></tbody></table></div><p class="sim">The bank statement itself is never changed.</p></details>`;
}
function historyTab(p) {
  const l = S.log.filter(e => e.id === p.id || e.id === "All");
  return l.length ? `<ol class="hist">${l.map(e => `<li><small>${when(e.at)}, ${e.who}</small><p>${esc(e.reason)}</p>${e.before && e.before !== e.after ? `<small>${e.before} to ${e.after}</small>` : ""}${e.ref ? `<small>${esc(e.ref)}</small>` : ""}</li>`).join("")}</ol>` : `<p>Nothing has happened yet. Each action is recorded here with the time, the person and the reason.</p>`;
}
function actions(p, w, v) {
  const s = v.status, h = [];
  if (REQUESTABLE.includes(s) && !w.request) h.push(btn("draft", "Draft collector request", "go"));
  if (s === "classify") return `<div class="decide"><label for="why">Why?</label><input id="why" maxlength="80" autocomplete="off" placeholder="For example, confirmed with the bank"><div class="bar">${btn("eligible", "It is a customer payment", "go")}${btn("exclude", "Exclude it")}</div></div>`;
  if (s === "ready") return `<div class="decide"><label class="tick"><input type="checkbox" id="sure"> I checked the customer, invoice and amount in the ERP</label><div class="bar">${btn("enter", "Enter the receipt", "go")}</div></div>`;
  if (["applied", "archivefail"].includes(s)) h.push(btn("archive", s === "applied" ? "File the email" : "Retry the archive", "go"));
  if (s === "applied") h.push(btn("failarchive", S.failNextArchive ? "Next copy will fail. Undo" : "Make the next copy fail"));
  if (s === "pending") h.push(btn("overnight", "Run the overnight check", "go"), btn("mismatch", "Try a mismatch"));
  if (["ru", "r5", "gl", "glblocked", "customer", "currency", "closed", "investigate"].includes(s)) h.push(w.handedAt ? `<p class="good"><b>✓ In the specialist queue</b></p>` : btn("handoff", "Send to a specialist", "go"));
  if (!w.receipt && s !== "excluded" && s !== "duplicate") h.push(`<button type="button" disabled aria-describedby="reason">Enter the receipt: locked</button>`);
  return h.length ? `<div class="bar">${h.join("")}</div>` : "";
}
function drawDetail() {
  const p = find(S, U.id), w = S.work[p.id], v = view(S, p.id), [label, group] = STATUS[v.status], ls = v.lines?.length ? v.lines : claimedLines(p);
  const gone = group === "excluded", inv = ls.map(l => erpInvoice(p, l[0])).filter(Boolean), total = w.receipt ? w.receipt.amountCents : v.lines?.length ? v.sum - (v.evidence?.doc?.claimedCreditCents || 0) : p.balanceCents, diff = p.creditCents - total;
  const tone = { ready: "good", done: "good", posting: "info", excluded: "mute" }[group] || "warn", tabs = [["proof", "Proof"], ["receipt", "Receipt"], ["history", "History"]];
  $(".app").classList.toggle("guided", U.guide);
  $("#detail").innerHTML = `<div class="d1"><div class="dhead"><h3 id="dname" tabindex="-1">${esc(p.customer)}</h3><small>${p.id}, ${date(p.date)}. ${esc(p.description)}</small></div>
  ${gone || v.status === "classify" ? "" : `<div class="tiles"><div><span>Bank credit</span><b>${money(p.creditCents, p.currency)}</b></div><div><span>${ls.length > 1 ? ls.length + " invoices" : "Invoice " + ls[0][0]}</span><b>${money(total, inv[0]?.currency)}</b></div><div><span>Difference</span><b>${inv[0] && inv[0].currency !== p.currency ? "Not comparable" : money(diff, p.currency)}</b></div></div>`}
  <div class="banner ${tone}"><b>${tone === "good" ? "✓" : tone === "warn" ? "!" : "•"} ${label}</b><p id="reason">${esc(v.reason)}</p></div></div>
  <div class="d2">  ${v.checks.length && !w.stage ? `<ul class="checks">${v.checks.map(c => `<li class="${c.state}"><i aria-hidden="true">${ICON[c.state]}</i><span>${c.label}</span><b>${esc(c.text)}</b></li>`).join("")}</ul>` : ""}
  ${actions(p, w, v)}<p id="err" class="warn" role="alert"></p></div>
  <div class="d3">${gone ? "" : `<div class="tabs2" role="tablist" aria-label="Payment details">${tabs.map(([k, l]) => `<button type="button" role="tab" id="tab-${k}" aria-controls="tabp" aria-selected="${U.tab === k}" tabindex="${U.tab === k ? 0 : -1}" data-tab="${k}">${l}</button>`).join("")}</div><div id="tabp" role="tabpanel" aria-labelledby="tab-${U.tab}">${U.tab === "proof" ? proofTab(p, w, v) : U.tab === "receipt" ? receiptTab(p, w) : historyTab(p)}</div>`}</div>`;
}
const draw = () => { drawMap(); drawGuide(); drawQueue(); drawDetail(); save(); };

/* ---------- actions ---------- */
function go(a) { const r = act(S, a); S = r.state; $("#live").textContent = ""; draw(); $("#live").textContent = r.message; if (!r.ok) $("#err").textContent = r.message; return r.ok; }
const DO = {
  draft: id => { U.tab = "proof"; go({ type: "draft", id }); }, send: id => go({ type: "send", id }), remind: id => go({ type: "remind", id }),
  vague: id => go({ type: "reply", id, kind: "vague" }), valid: id => go({ type: "reply", id, kind: "valid" }), confirmReply: id => go({ type: "confirmReply", id }),
  enter: id => { const confirmed = $("#sure").checked; if (confirmed) U.tab = "receipt"; go({ type: "enter", id, confirmed }); }, archive: id => { U.tab = "receipt"; go({ type: "archive", id }); },
  failarchive: () => go({ type: "failArchive", on: !S.failNextArchive }), overnight: id => { U.tab = "history"; go({ type: "overnight", id }); }, mismatch: id => { U.tab = "history"; go({ type: "overnight", id, mismatch: true }); },
  handoff: id => go({ type: "handoff", id }), eligible: id => go({ type: "classify", id, as: "eligible", reason: $("#why").value }), exclude: id => go({ type: "classify", id, as: "exclude", reason: $("#why").value }),
  read: id => { U.read[id] = true; draw(); $("#live").textContent = "Document read. Simulated."; }, h24: () => go({ type: "advance", hours: 24 }), h48: () => go({ type: "advance", hours: 48 }),
  next: () => { const i = guideAt(); U.id = "P-001"; if (GUIDE[i]) GUIDE[i][2](); }, explore: () => { U.guide = false; U.filter = "all"; draw(); $("#find").focus({ preventScroll: true }); },
  reset: () => { const g = U.guide; S = initial(CASES); U = { ...freshUi(), guide: g, flow: U.flow, step: U.step }; $("#find").value = ""; draw(); $("#live").textContent = "The example was reset."; }
};
function startGuide() { S = initial(CASES); U = { ...freshUi(), flow: U.flow, step: U.step, guide: true }; $("#find").value = ""; draw(); $("#try").scrollIntoView({ block: "start" }); document.querySelector('[data-a="next"]').focus({ preventScroll: true }); }
document.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b || b.disabled) return; const d = b.dataset;
  if (d.a) { const guided = d.a === "next"; DO[d.a](U.id); (guided ? document.querySelector("#guide button.go") : document.querySelector(`#detail [data-a="${d.a}"]`) || (b.isConnected ? b : $("#dname")))?.focus({ preventScroll: true }); }
  else if (d.flow) { U.flow = d.flow; draw(); }
  else if (d.step) { U.step = +d.step; draw(); document.querySelector(`[data-step="${d.step}"]`).focus({ preventScroll: true }); if (innerWidth < 900) $("#stepinfo").scrollIntoView({ block: "center" }); }
  else if (d.filter) { U.filter = d.filter; draw(); document.querySelector(`[data-filter="${d.filter}"]`).focus({ preventScroll: true }); }
  else if (d.id) { U.id = d.id; U.tab = "proof"; draw(); if (innerWidth < 900) $("#detail").scrollIntoView({ block: "start" }); $("#dname").focus({ preventScroll: true }); }
  else if (d.tab) { U.tab = d.tab; draw(); $("#tab-" + d.tab).focus({ preventScroll: true }); }
  else if (b.classList.contains("start")) startGuide();
});
document.addEventListener("keydown", e => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key], t = e.target.closest?.('[role="tab"]'); if (!step || !t) return;
  const all = [...t.parentElement.querySelectorAll('[role="tab"]')], n = all[(all.indexOf(t) + step + all.length) % all.length], sel = n.dataset.tab ? "#tab-" + n.dataset.tab : `[data-flow="${n.dataset.flow}"]`;
  n.click(); document.querySelector(sel).focus({ preventScroll: true }); e.preventDefault();
});
$("#find").addEventListener("input", e => { U.q = e.target.value; drawQueue(); save(); });
$("#find").value = U.q; draw();
