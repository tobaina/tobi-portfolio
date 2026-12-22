// Simulated Email, ERP and file storage. Everything is built from the fictional
// seed in fixtures.js. Nothing here opens a connection or reads a real file.
export const COLLECTOR = "alex@example.invalid";
export const DAY = 864e5;
export const money = (c, cur) => (cur ? cur + " " : "") + (c < 0 ? "-" : "") + (Math.abs(c) / 100).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const dayOf = iso => Date.parse(iso + "T12:00:00Z");

const slug = s => s.toLowerCase().replace(/[^a-z]+/g, "");
const shift = (iso, d) => new Date(dayOf(iso) + d * DAY).toISOString().slice(0, 10);

// Remittance lines a customer would have written, worked out from the seed.
export const claimedLines = p => p.allocations || [[p.invoice, p.allocationCents ?? p.balanceCents]];

// ---- Email: the Cash Application folder ----
export function messagesFor(p) {
  if (!p.evidence) return [];
  const refs = p.candidateRefs || ["R-" + p.id.slice(-2)];
  return refs.map((ref, i) => ({
    ref, type: p.evidence, readable: !/unreadable/i.test(p.evidence),
    from: p.department ? p.department.toLowerCase() + "@example.invalid" : "payables@" + slug(p.customer) + ".example.invalid",
    subject: p.department ? `${p.department} receipt, ${p.customer}` : `Payment advice, ${p.customer}`,
    received: p.received || shift(p.date, -1 - i), promised: p.promised || p.date,
    customer: p.customer, currency: p.currency,
    amountCents: p.creditCents || p.debitCents || 0,
    lines: claimedLines(p), claimedCreditCents: p.claimedCreditCents || 0,
    department: p.department || null, gl: p.gl || null
  }));
}
// Widen the search in stages. Look both sides of the bank date, never past the demo clock.
export const WINDOWS = [7, 14, 30, 90, Infinity];
export function searchMail(p, clock) {
  const all = messagesFor(p).filter(m => dayOf(m.received) <= clock + DAY / 2), trail = [];
  for (const days of WINDOWS) {
    const near = d => Math.abs(dayOf(d) - dayOf(p.date)) <= days * DAY;
    const hits = all.filter(m => near(m.received) || (m.promised && near(m.promised)));
    trail.push({ days, hits: hits.length });
    if (hits.length) return { trail, hits, byPromise: hits.some(m => !near(m.received)) };
  }
  return { trail, hits: [], byPromise: false };
}

// ---- ERP: narrow lookups only, no master export ----
export function erpInvoice(p, no) {
  const line = (p.allocations || []).find(a => a[0] === no);
  if (!line && no !== p.invoice) return null;
  return { no, owner: p.invoiceOwner || p.customer, currency: p.invoiceCurrency || p.currency, open: p.open !== false, balanceCents: line ? line[1] : p.balanceCents };
}
export const erpCustomer = p => ({ payor: p.customer.toUpperCase(), verified: p.customerVerified !== false });
export const erpCreditOnFile = p => p.creditOnFile === true;
export const erpContact = p => ({ search: p.customer, collector: p.collector || COLLECTOR });
export const erpPosted = (p, r, mismatch) => ({ batch: r.batch, currency: p.currency, amountCents: r.amountCents - (mismatch ? 1000 : 0) });

// ---- File storage: the archive ----
export function archiveName(p, r) {
  return `${r.appliedOn} ${p.customer}, batch ${r.batch}.msg`;
}
