// Decision rules for the cash application prototype.
// No screen code in here. Every rule is enforced again inside act(), so a button
// that is wrongly enabled still cannot apply money.
import { searchMail, erpInvoice, erpCustomer, erpCreditOnFile, erpContact, erpPosted, archiveName, claimedLines, money, DAY } from "./adapters.js";

export const START = Date.parse("2026-12-18T09:00:00-05:00");
export const HOUR = 36e5;
export const FOLLOW_UP_HOURS = 24, REMINDER_HOURS = 48;
export const CONFIG = { entity: "Operating", currencies: ["CAD", "USD"], firstBatch: 4393 };

export const STATUS = {
  excluded: ["Excluded", "excluded"], classify: ["Classification review", "hold"],
  backup: ["Backup required", "backup"], manual: ["Manual review", "hold"], ambiguous: ["Ambiguous evidence", "hold"],
  customer: ["Wrong customer", "hold"], currency: ["Currency mismatch", "hold"], closed: ["Closed invoice", "hold"],
  short: ["Allocation mismatch", "hold"], ru: ["Overpayment review", "specialist"], r5: ["Credit review", "specialist"],
  gl: ["GL specialist review", "specialist"], glblocked: ["GL evidence missing", "specialist"],
  duplicate: ["Already submitted", "stopped"], ready: ["Ready for review", "ready"],
  applied: ["Applied, archive next", "posting"], archivefail: ["Archive failed", "posting"], pending: ["Pending posting", "posting"],
  reconciled: ["Reconciled", "done"], investigate: ["Posting investigation", "stopped"]
};
export const localDate = t => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(t);

// 1. Which bank rows belong in this process at all?
export function classify(p, cfg = CONFIG) {
  if (p.entity !== cfg.entity) return { kind: "exclude", why: "This row belongs to another company." };
  if (!cfg.currencies.includes(p.currency)) return { kind: "exclude", why: "Only the CAD and USD accounts are in scope." };
  if (p.debitCents > 0 || !(p.creditCents > 0)) return { kind: "exclude", why: "This row is a debit. Only credits are applied." };
  if (/^LOCKBOX\b/i.test(p.description)) return { kind: "exclude", why: "Lockbox money is handled by its own process." };
  if (/^CARD\b/i.test(p.description)) return { kind: "exclude", why: `Card settlement. The description says so${p.marked ? " and the row is marked as a card payment" : ""}.` };
  if (p.marked) return { kind: "review", why: "The row is marked like a card payment, but the description does not say so. The mark alone is not enough." };
  if (p.serial) return { kind: "review", why: `Serial ${p.serial} is not a known type. A serial number alone is never a reason to discard money.` };
  if (/INTERNAL|TRANSFER BETWEEN/i.test(p.description)) return { kind: "review", why: "This may be an internal transfer." };
  return { kind: "eligible", why: "A CAD or USD credit for the operating company." };
}

// 2. What evidence do we hold? A confirmed collector instruction counts. A vague reply never does.
export function evidenceFor(p, w, clock) {
  const reply = (w.replies || []).find(r => r.confirmed);
  if (reply) return { kind: "one", source: "Collector instruction", doc: reply, search: null };
  const search = searchMail(p, clock);
  if (!search.hits.length) return { kind: "none", search };
  if (search.hits.length > 1) return { kind: "many", search, docs: search.hits };
  return { kind: search.hits[0].readable ? "one" : "unreadable", source: search.hits[0].type, doc: search.hits[0], search };
}

// 3. Run every check, then route on the first one that fails.
export function assess(p, w = {}, clock = START, seen = new Set()) {
  const out = (status, reason, checks = []) => ({ status, reason, checks });
  const cls = w.classifiedAs ? { kind: w.classifiedAs, why: w.classReason } : classify(p);
  if (cls.kind === "exclude") return out("excluded", cls.why);
  if (cls.kind === "review") return out("classify", cls.why);
  if (w.stage) return out(w.stage, w.stageReason || "");

  const ev = evidenceFor(p, w, clock), doc = ev.kind === "one" ? ev.doc : null;
  const lines = doc ? doc.lines : [], inv = (lines.length ? lines.map(l => l[0]) : [p.invoice]).map(n => erpInvoice(p, n));
  const cust = erpCustomer(p), sum = lines.reduce((t, l) => t + l[1], 0), claimed = doc ? doc.claimedCreditCents || 0 : 0;
  const duplicate = !!(p.priorBatch || w.receipt || seen.has(p.id));
  const owner = cust.verified && inv.every(i => i && i.owner === p.customer), cur = inv.every(i => i && i.currency === p.currency), open = inv.every(i => i && i.open);
  const fits = lines.every((l, i) => l[1] <= (inv[i]?.balanceCents ?? 0));
  const c = (label, ok, yes, no) => ({ label, state: ok === null ? "wait" : ok ? "ok" : "no", text: ok === null ? "Waiting for evidence" : ok ? yes : no });
  const checks = [
    c("Not submitted before", !duplicate, "No earlier receipt", `Batch ${p.priorBatch || w.receipt?.batch || "on file"}`),
    c("Customer", owner, "Verified in the ERP", inv[0] && inv[0].owner !== p.customer ? `Invoice belongs to ${inv[0].owner}` : "Not verified"),
    c("Currency", cur, `${p.currency} on both`, `Payment ${p.currency}, invoice ${inv[0]?.currency}`),
    c("Invoice is open", open, "Open", "Closed"),
    c("Remittance or collector email", !!doc, ev.source, { none: "Missing", many: `${ev.docs?.length} possible matches`, unreadable: "Cannot be read" }[ev.kind]),
    c("Allocation equals the payment", doc ? sum - claimed === p.creditCents && !claimed && fits : null, "Exact, to the cent", claimed ? `Claims a credit of ${money(claimed)}` : `Difference ${money(p.creditCents - sum)}`)
  ];
  const go = (s, r) => ({ ...out(s, r, checks), evidence: ev, lines, sum });
  if (duplicate) return go("duplicate", `This payment was already submitted in batch ${p.priorBatch || w.receipt?.batch || "on file"}. A second receipt is blocked.`);
  if (p.department) return p.gl && doc && doc.department && doc.gl
    ? go("gl", `${p.department} supplied GL code ${doc.gl}. A specialist posts this. It cannot become a standard receipt.`)
    : go("glblocked", "This looks like a direct GL item, but no department email gives a GL code. The code is never guessed.");
  if (ev.kind === "none") return go("backup", p.creditCents === p.balanceCents ? "The amount matches. Obtain the remittance or written confirmation from the assigned collector." : "There is no remittance. Obtain backup before applying this payment.");
  if (ev.kind === "many") return go("ambiguous", `${ev.docs.length} remittances fit this amount. A person must decide which one is right.`);
  if (ev.kind === "unreadable") return go("manual", "The attachment cannot be read, so nothing was extracted. A person must open it or ask for a new copy.");
  if (!owner) return go("customer", `Invoice ${lines[0][0]} belongs to ${inv[0]?.owner || "nobody on file"}, not ${p.customer}.`);
  if (!cur) return go("currency", `The payment is in ${p.currency} and the invoice is in ${inv[0].currency}.`);
  if (!open) return go("closed", `Invoice ${lines[0][0]} is already closed.`);
  if (claimed && !erpCreditOnFile(p)) return go("r5", `The customer deducted a credit of ${money(claimed, p.currency)} that is not on file. It goes to credit review.`);
  if (sum - claimed > p.creditCents || !fits) return go("short", `The remittance lists ${money(sum, p.currency)} but the bank received ${money(p.creditCents, p.currency)}. Hold for short payment instructions.`);
  if (sum - claimed < p.creditCents) return go("ru", `The bank received ${money(p.creditCents - sum, p.currency)} more than the invoices. The excess goes to overpayment review.`);
  if (claimed) return go("r5", "A credit note is part of this payment. It needs separate review.");
  return go("ready", "Every check passed. A finance specialist confirms the entry.");
}

// ---- State ----
export function initial(cases) {
  const work = {};
  for (const p of cases) {
    const w = work[p.id] = { replies: [] };
    if (p.batch) {
      w.receipt = { batch: p.batch, amountCents: p.creditCents, appliedOn: p.date, payor: p.customer.toUpperCase() };
      w.archived = !!p.archived; w.folder = p.archived ? "Completed" : "Cash Application";
      w.stage = p.archived ? "pending" : p.archiveError ? "archivefail" : "applied";
      w.stageReason = p.archived ? "The receipt is entered and filed. It is waiting for the overnight posting cycle." : "The receipt is entered, but the archive copy failed. The email stays where it is until the copy succeeds.";
    }
  }
  return { cases, work, clock: START, nextBatch: CONFIG.firstBatch, log: [], failNextArchive: false };
}
export const find = (s, id) => s.cases.find(p => p.id === id);
export const view = (s, id) => assess(find(s, id), s.work[id], s.clock);
export const REQUESTABLE = ["backup", "manual", "ambiguous", "short"];
export function requestInfo(s, id) {
  const r = s.work[id].request; if (!r?.sentAt) return { sent: false };
  const hours = Math.floor((s.clock - r.sentAt) / HOUR), replied = s.work[id].replies.length > 0;
  return { sent: true, hours, replied, due: !replied && hours >= FOLLOW_UP_HOURS, canRemind: !replied && hours >= REMINDER_HOURS && !r.remindedAt };
}
export const replyFor = (p, kind) => kind === "vague"
  ? { kind, from: erpContact(p).collector, body: "Thanks, looking into it.", lines: [] }
  : { kind, from: erpContact(p).collector, customer: p.customer, currency: p.currency, amountCents: p.creditCents, lines: [[p.invoice, Math.min(p.creditCents, p.balanceCents)]],
      body: `Confirmed with ${p.customer}. Please apply ${p.currency} ${money(p.creditCents)} to invoice ${p.invoice}.` };
// A reply only counts when it comes from the assigned collector and names all four facts.
export const replyIsInstruction = (p, r) => r.from === erpContact(p).collector && r.customer === p.customer && r.currency === p.currency && r.amountCents === p.creditCents && r.lines.length > 0;

export function act(state, action) {
  const { type, id } = action, p = id && find(state, id), s = { ...state, work: { ...state.work }, log: state.log };
  const w = id ? (s.work[id] = { ...state.work[id], replies: [...state.work[id].replies] }) : null;
  const before = id ? view(state, id).status : null;
  const no = message => ({ state, ok: false, message });
  const yes = (message, who = "Finance", ref = "") => {
    const after = id ? view(s, id).status : null;
    s.log = [{ at: s.clock, who, id: id || "All", before: before && STATUS[before][0], after: after && STATUS[after][0], reason: message, ref }, ...state.log];
    return { state: s, ok: true, message };
  };
  if (id && !p) return no("That payment is not on the statement.");
  switch (type) {
    case "classify": {
      if (before !== "classify") return no("This row does not need a classification decision.");
      if (!action.reason || action.reason.trim().length < 4) return no("Please give a short reason first.");
      w.classifiedAs = action.as === "exclude" ? "exclude" : "eligible"; w.classReason = action.reason.trim();
      return yes(`Row marked ${w.classifiedAs === "eligible" ? "as a customer payment" : "as excluded"}. Reason: ${w.classReason}`);
    }
    case "draft":
      if (!REQUESTABLE.includes(before)) return no("This payment does not need backup from the collector.");
      if (w.request) return no("A request is already drafted.");
      w.request = { to: erpContact(p).collector, draftedAt: s.clock };
      return yes("Backup request drafted for the assigned collector.", "Assistant");
    case "send":
      if (!w.request) return no("Draft the request first.");
      if (w.request.sentAt) return no("The request was already sent. A second one was not created.");
      w.request = { ...w.request, sentAt: s.clock };
      return yes("Backup request sent to the collector. Simulated.", "Finance", w.request.to);
    case "remind": {
      const r = requestInfo(state, id);
      if (!r.canRemind) return no(r.replied ? "The collector has replied, so no reminder is needed." : w.request?.remindedAt ? "A reminder was already sent." : "A reminder is offered after 48 hours.");
      w.request = { ...w.request, remindedAt: s.clock };
      return yes("Reminder sent to the collector. Simulated.", "Finance", w.request.to);
    }
    case "reply": {
      if (!w.request?.sentAt) return no("Nobody has been asked yet.");
      if (w.replies.some(r => r.kind === action.kind)) return no("That reply is already in the thread.");
      w.replies.push({ ...replyFor(p, action.kind), at: s.clock, confirmed: false });
      return yes(action.kind === "vague" ? "The collector replied without an instruction. The payment is still blocked." : "The collector sent a written instruction. A person must confirm it.", "Collector", "Email thread");
    }
    case "confirmReply": {
      const i = w.replies.findIndex(r => !r.confirmed && replyIsInstruction(p, r));
      if (i < 0) return no("No reply names the customer, invoice, currency and amount.");
      w.replies[i] = { ...w.replies[i], confirmed: true };
      return yes("Collector instruction confirmed as evidence. All checks were run again.", "Finance", "Email thread");
    }
    case "enter": {
      if (before !== "ready") return no(before === "duplicate" || w.receipt ? "A receipt already exists. A second one is blocked." : `Blocked. ${view(state, id).reason}`);
      if (action.confirmed !== true) return no("Confirm that you checked the entry in the ERP.");
      w.receipt = { batch: String(s.nextBatch), amountCents: p.creditCents, appliedOn: localDate(s.clock), payor: erpCustomer(p).payor, evidence: view(state, id).evidence.source };
      s.nextBatch++; w.stage = "applied"; w.folder = "Cash Application"; w.stageReason = "The receipt is entered. File the email thread next.";
      return yes(`Receipt entered by a person in the simulated ERP. Batch ${w.receipt.batch}.`, "Finance", "Batch " + w.receipt.batch);
    }
    case "archive": {
      if (!["applied", "archivefail"].includes(before)) return no(w.archived ? "The email is already filed." : "Enter the receipt before filing the email.");
      if (s.failNextArchive) {
        s.failNextArchive = false; w.stage = "archivefail"; w.stageReason = "The archive copy failed. The email stays where it is. Retry the archive only.";
        return yes("Archive copy failed. The receipt was not touched.", "Finance", archiveName(p, w.receipt));
      }
      w.archived = true; w.folder = "Completed"; w.stage = "pending"; w.stageReason = "The receipt is entered and filed. It is waiting for the overnight posting cycle.";
      return yes("Full email thread filed and moved to Completed. Simulated.", "Finance", archiveName(p, w.receipt));
    }
    case "overnight": {
      if (before !== "pending") return no("Only a filed receipt can go through the posting check.");
      s.clock = Date.parse(localDate(s.clock + DAY) + "T07:00:00-05:00");
      const got = erpPosted(p, w.receipt, action.mismatch), good = got.batch === w.receipt.batch && got.currency === p.currency && got.amountCents === w.receipt.amountCents;
      w.posted = got; w.stage = good ? "reconciled" : "investigate";
      w.stageReason = good ? "Batch, currency and amount all agree with the bank." : `The ERP shows ${money(got.amountCents, got.currency)} and the bank shows ${money(w.receipt.amountCents, p.currency)}. Investigate. Do not post again.`;
      return yes(good ? "Overnight posting agrees with the bank. Reconciled." : "Overnight posting does not agree. Investigation opened, with no second posting.", "Finance", "Batch " + got.batch);
    }
    case "handoff":
      if (!["ru", "r5", "gl", "glblocked", "customer", "currency", "closed", "duplicate", "investigate"].includes(before)) return no("This payment does not need a specialist.");
      if (w.handedAt) return no("This is already in the specialist queue.");
      w.handedAt = s.clock; return yes("Sent to the specialist queue with the evidence attached.");
    case "advance":
      if (![24, 48].includes(action.hours)) return no("Move the clock by 24 or 48 hours.");
      s.clock += action.hours * HOUR; return yes(`Demo clock moved forward ${action.hours} hours.`, "Demo");
    case "failArchive": s.failNextArchive = !!action.on; return { state: s, ok: true, message: action.on ? "The next archive copy will fail." : "Archive copies will succeed." };
    default: return no("Unknown action.");
  }
}
// The tracking entry. The source statement is never changed.
export const sheetRow = (p, w) => ({ batch: w.receipt?.batch || "", customer: w.receipt ? p.customer : "", applied: w.receipt?.appliedOn || "", comment: w.receipt ? (w.stage === "reconciled" ? "Applied and reconciled" : w.stage === "investigate" ? "Posting does not agree, investigating" : "Applied, posting to confirm") : "" });
