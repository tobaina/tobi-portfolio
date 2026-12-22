// node --test tests/cash-application.test.mjs
import test from "node:test"; import assert from "node:assert/strict"; import { readFileSync } from "node:fs";
import { CASES } from "../cash-application/fixtures.js";
import * as R from "../cash-application/rules.js"; import * as A from "../cash-application/adapters.js";
const oracle = readFileSync(new URL("./cash-application-acceptance.csv", import.meta.url), "utf8").trim().split(/\r?\n/).slice(1).map(l => [l.slice(0, 5), l.slice(6)]);
const fresh = () => R.initial(structuredClone(CASES)), st = (s, id) => R.view(s, id).status;
const run = (s, ...as) => as.reduce((x, a) => { const r = R.act(x, a); assert.ok(r.ok, a.type + ": " + r.message); return r.state; }, s);
const deny = (s, a, re) => { const r = R.act(s, a); assert.equal(r.ok, false); assert.equal(r.state, s); if (re) assert.match(r.message, re); };
const valid = id => [{ type: "draft", id }, { type: "send", id }, { type: "reply", id, kind: "valid" }, { type: "confirmReply", id }];
const post = id => [{ type: "enter", id, confirmed: true }, { type: "archive", id }, { type: "overnight", id }];

const checks = {
  "P-001"(s, id) { assert.equal(st(s, id), "backup"); deny(s, { type: "enter", id, confirmed: true }, /remittance/);
    s = run(s, { type: "draft", id }, { type: "send", id }, { type: "reply", id, kind: "vague" }); assert.equal(st(s, id), "backup"); deny(s, { type: "confirmReply", id }); deny(s, { type: "enter", id, confirmed: true });
    s = run(s, { type: "reply", id, kind: "valid" }); assert.equal(st(s, id), "backup", "needs a person to confirm"); s = run(s, { type: "confirmReply", id }); assert.equal(st(s, id), "ready"); },
  "P-002"(s, id) { const v = R.view(s, id); assert.equal(v.status, "ready"); assert.equal(v.lines.length, 2); assert.equal(v.sum, 751000); },
  "P-003"(s, id) { assert.equal(st(s, id), "short"); deny(s, { type: "enter", id, confirmed: true }); },
  "P-004"(s, id) { assert.equal(st(s, id), "duplicate"); deny(s, { type: "enter", id, confirmed: true }, /second/i); },
  "P-005"(s, id) { assert.equal(st(s, id), "pending"); assert.equal(st(run(s, { type: "overnight", id }), id), "reconciled"); const bad = run(s, { type: "overnight", id, mismatch: true }); assert.equal(st(bad, id), "investigate"); deny(bad, { type: "overnight", id }); deny(bad, { type: "enter", id, confirmed: true }); },
  "P-006"(s, id) { const v = R.view(s, id); assert.equal(v.status, "ready"); assert.equal(v.evidence.search.byPromise, true); assert.equal(v.evidence.doc.received, "2026-09-11"); assert.equal(R.find(s, id).currency, "USD"); },
  "P-007"(s, id) { assert.equal(st(s, id), "ru"); deny(s, { type: "enter", id, confirmed: true }); },
  "P-008"(s, id) { assert.equal(st(s, id), "r5"); deny(s, { type: "enter", id, confirmed: true }); },
  "P-009"(s, id) { assert.equal(st(s, id), "gl"); deny(s, { type: "enter", id, confirmed: true }); },
  "P-010"(s, id) { assert.equal(st(s, id), "excluded"); assert.match(R.view(s, id).reason, /Lockbox/); },
  "P-011"(s, id) { assert.equal(st(s, id), "excluded"); assert.match(R.view(s, id).reason, /Card settlement/); },
  "P-012"(s, id) { assert.equal(st(s, id), "excluded"); assert.match(R.view(s, id).reason, /Card settlement/); },
  "P-013"(s, id) { assert.equal(st(s, id), "excluded"); assert.match(R.view(s, id).reason, /Card settlement/); },
  "P-014"(s, id) { assert.equal(st(s, id), "classify"); assert.match(R.view(s, id).reason, /X-20/); },
  "P-015"(s, id) { assert.equal(st(s, id), "excluded"); assert.match(R.view(s, id).reason, /another company/); },
  "P-016"(s, id) { assert.equal(st(s, id), "excluded"); assert.match(R.view(s, id).reason, /debit/); },
  "P-017"(s, id) { assert.equal(st(s, id), "ambiguous"); assert.equal(R.find(s, id).creditCents, R.find(s, "P-002").creditCents); },
  "P-018"(s, id) { assert.equal(st(s, id), "currency"); },
  "P-019"(s, id) { const v = R.view(s, id); assert.equal(v.status, "manual"); assert.equal(v.lines.length, 0); },
  "P-020"(s, id) { assert.equal(st(s, id), "archivefail"); const batch = s.work[id].receipt.batch; deny(s, { type: "enter", id, confirmed: true }); s = run(s, { type: "archive", id }); assert.equal(st(s, id), "pending"); assert.equal(s.work[id].receipt.batch, batch); assert.equal(s.nextBatch, 4393); },
  "P-021"(s, id) { assert.equal(st(s, id), "customer"); assert.match(R.view(s, id).reason, /Oriole/); },
  "P-022"(s, id) { assert.equal(st(s, id), "closed"); },
  "P-023"(s, id) { assert.equal(st(s, id), "classify"); assert.match(R.view(s, id).reason, /mark alone/); },
  "P-024"(s, id) { assert.equal(st(s, id), "glblocked"); deny(s, { type: "enter", id, confirmed: true }); }
};
test("acceptance.csv and the seed cover the same payments", () => { assert.deepEqual(oracle.map(o => o[0]), CASES.map(c => c.id)); assert.deepEqual(Object.keys(checks), oracle.map(o => o[0])); });
for (const [id, text] of oracle) test(`${id} ${text}`, () => checks[id](fresh(), id));

test("status comes from the facts, not from the payment id", () => { const c = structuredClone(CASES); c.forEach((p, i) => p.id = "X-" + i); const a = fresh(), b = R.initial(c); CASES.forEach((p, i) => assert.equal(st(b, "X-" + i), st(a, p.id))); });
test("one cent either way stops a payment", () => { for (const [d, want] of [[-1, "short"], [1, "ru"]]) { const c = structuredClone(CASES); c.find(p => p.id === "P-002").creditCents += d; assert.equal(st(R.initial(c), "P-002"), want); } });
test("full path from blocked to reconciled", () => { const id = "P-001", s = run(fresh(), ...valid(id), ...post(id)); assert.equal(st(s, id), "reconciled"); assert.equal(s.work[id].folder, "Completed"); assert.equal(A.archiveName(R.find(s, id), s.work[id].receipt), "2026-12-18 Maple Ridge Office, batch 4393.msg"); assert.deepEqual(R.sheetRow(R.find(s, id), s.work[id]), { batch: "4393", customer: "Maple Ridge Office", applied: "2026-12-18", comment: "Applied and reconciled" }); });
test("application date follows the demo clock", () => { const id = "P-001", s = run(fresh(), { type: "draft", id }, { type: "send", id }, { type: "advance", hours: 24 }, { type: "reply", id, kind: "valid" }, { type: "confirmReply", id }, { type: "enter", id, confirmed: true }); assert.equal(s.work[id].receipt.appliedOn, "2026-12-19"); assert.match(A.archiveName(R.find(s, id), s.work[id].receipt), /2026-12-19/); });
test("repeated clicks never create a second request", () => { const id = "P-001"; let s = run(fresh(), { type: "draft", id }, { type: "send", id }); deny(s, { type: "send", id }, /already sent/); deny(s, { type: "draft", id }); });
test("follow up is due at 24 hours and a reminder is offered at 48", () => { const id = "P-001"; let s = run(fresh(), { type: "draft", id }, { type: "send", id }); assert.equal(R.requestInfo(s, id).due, false); s = run(s, { type: "advance", hours: 24 }); assert.equal(R.requestInfo(s, id).due, true); deny(s, { type: "remind", id }, /48/); s = run(s, { type: "advance", hours: 24 }); s = run(s, { type: "remind", id }); deny(s, { type: "remind", id }, /already/); });
test("a reply stops reminders", () => { const id = "P-001", s = run(fresh(), { type: "draft", id }, { type: "send", id }, { type: "reply", id, kind: "vague" }, { type: "advance", hours: 48 }); assert.equal(R.requestInfo(s, id).due, false); deny(s, { type: "remind", id }, /replied/); });
test("a reply from the wrong person or with a missing fact does not qualify", () => { const p = R.find(fresh(), "P-001"), r = R.replyFor(p, "valid"); assert.ok(R.replyIsInstruction(p, r)); for (const bad of [{ from: "someone@example.invalid" }, { customer: "Lakeview Paper" }, { currency: "USD" }, { amountCents: 1 }, { lines: [] }]) assert.equal(R.replyIsInstruction(p, { ...r, ...bad }), false); });
test("a receipt needs a person to confirm it", () => deny(fresh(), { type: "enter", id: "P-002" }, /Confirm/));
test("a second receipt is always blocked", () => { const s = run(fresh(), { type: "enter", id: "P-002", confirmed: true }); deny(s, { type: "enter", id: "P-002", confirmed: true }, /already exists/); assert.equal(R.assess(R.find(s, "P-006"), {}, s.clock, new Set(["P-006"])).status, "duplicate"); });
test("batch numbers are unique", () => { const s = run(fresh(), { type: "enter", id: "P-002", confirmed: true }, { type: "enter", id: "P-006", confirmed: true }); assert.notEqual(s.work["P-002"].receipt.batch, s.work["P-006"].receipt.batch); });
test("a failed archive leaves the email in place and only the archive is retried", () => { const id = "P-002"; let s = run(fresh(), { type: "enter", id, confirmed: true }, { type: "failArchive", on: true }, { type: "archive", id }); assert.equal(st(s, id), "archivefail"); assert.equal(s.work[id].folder, "Cash Application"); deny(s, { type: "overnight", id }); s = run(s, { type: "archive", id }); assert.equal(s.work[id].folder, "Completed"); });
test("the posting check waits for the archive", () => deny(run(fresh(), { type: "enter", id: "P-002", confirmed: true }), { type: "overnight", id: "P-002" }));
test("a classification decision needs a reason and then runs every check", () => { deny(fresh(), { type: "classify", id: "P-014", as: "eligible", reason: "" }, /reason/); assert.equal(st(run(fresh(), { type: "classify", id: "P-014", as: "eligible", reason: "Confirmed with bank" }), "P-014"), "ready"); assert.equal(st(run(fresh(), { type: "classify", id: "P-023", as: "exclude", reason: "Card batch confirmed" }), "P-023"), "excluded"); });
test("a short payment can proceed on a written instruction, up to the bank amount", () => { const s = run(fresh(), ...valid("P-003")); const v = R.view(s, "P-003"); assert.equal(v.status, "ready"); assert.equal(v.sum, 420000); });
test("an instruction cannot override the wrong customer, currency or a closed invoice", () => { for (const id of ["P-018", "P-021", "P-022"]) deny(fresh(), { type: "draft", id }); });
test("a GL item never becomes a standard receipt", () => { for (const id of ["P-009", "P-024"]) { deny(fresh(), { type: "draft", id }); deny(fresh(), { type: "enter", id, confirmed: true }); assert.ok(R.act(fresh(), { type: "handoff", id }).ok); } });
test("search widens in order and never looks past the clock", () => { const p = { ...R.find(fresh(), "P-006"), promised: "2026-09-20" }, r = A.searchMail(p, R.START); assert.deepEqual(r.trail.map(t => t.days), [7, 14, 30, 90]); assert.equal(A.searchMail({ ...p, received: "2026-12-30" }, R.START).hits.length, 0); });
test("the log records who, what, before and after", () => { const s = run(fresh(), { type: "enter", id: "P-002", confirmed: true }), l = s.log[0]; assert.equal(l.before, "Ready for review"); assert.equal(l.after, "Applied, archive next"); assert.ok(l.who && l.reason && l.ref && l.at); });
test("actions do not change the earlier state", () => { const a = fresh(), snap = JSON.stringify(a); run(a, ...valid("P-001"), ...post("P-001")); assert.equal(JSON.stringify(a), snap); });
