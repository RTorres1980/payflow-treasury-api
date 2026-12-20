// Pure calculations for the PayFlow Treasury API. Amounts are integer cents. No money moves.
export class Invalid extends Error {}
const bad = m => { throw new Invalid(m); };
const obj = (v, n) => (v && typeof v === 'object' && !Array.isArray(v)) ? v : bad(`${n} must be an object.`);
const arr = (v, n) => Array.isArray(v) ? v : bad(`${n} must be an array.`);
const int = (v, n, min = 0) => (Number.isSafeInteger(v) && v >= min) ? v : bad(`${n} must be a whole number${min > -Infinity ? ` of at least ${min}` : ''}.`);
const total = (xs, n) => int(xs.reduce((t, x) => t + x, 0), n, -Infinity);
const date = (v, n) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) bad(`${n} must be a date like 2027-01-19.`);
  const d = new Date(v + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === v ? v : bad(`${n} is not a real date.`);
};
const routing = (v, n) => (typeof v === 'string' && /^\d{9}$/.test(v)) ? v : bad(`${n} must be 9 digits.`);
export const abaSum = r => [...r].reduce((t, d, i) => t + [3, 7, 1][i % 3] * Number(d), 0);

export function validateRouting(q) {
  const r = routing(obj(q, 'Body').routing_number, 'routing_number'), sum = abaSum(r);
  // 000000000 passes the arithmetic but is never a real routing number.
  const valid = sum > 0 && sum % 10 === 0;
  return { routing_number: r, valid, checksum_total: sum, reason: valid ? null : 'checksum_failed' };
}

export function fundingSchedule(q) {
  obj(q, 'Body');
  const pay = date(q.pay_date, 'pay_date');
  const credit = int(q.credit_lead_banking_days, 'credit_lead_banking_days');
  const debit = int(q.debit_lead_banking_days, 'debit_lead_banking_days');
  if (credit > 60 || debit > 60) bad('Lead times cannot be more than 60 banking days.');
  if (debit < credit) bad('debit_lead_banking_days must be at least credit_lead_banking_days.');
  const hol = new Set(arr(q.holidays, 'holidays').map((h, i) => date(h, `holidays[${i}]`)));
  const closed = d => [0, 6].includes(d.getUTCDay()) || hol.has(d.toISOString().slice(0, 10));
  if (closed(new Date(pay + 'T00:00:00Z'))) bad('pay_date must be a banking day.');
  const back = n => {
    const d = new Date(pay + 'T00:00:00Z');
    while (n > 0) { d.setUTCDate(d.getUTCDate() - 1); if (!closed(d)) n--; }
    return d.toISOString().slice(0, 10);
  };
  return { pay_date: pay, credit_file_date: back(credit), funding_debit_date: back(debit),
    total_funding_cents: total([int(q.net_pay_cents, 'net_pay_cents'), int(q.tax_liability_cents, 'tax_liability_cents')], 'Total funding') };
}

export function achPreview(q) {
  const es = arr(obj(q, 'Body').entries, 'entries');
  if (!es.length) bad('entries must have at least one item.');
  es.forEach((e, i) => {
    obj(e, `entries[${i}]`); routing(e.routing_number, `entries[${i}].routing_number`);
    if (!abaSum(e.routing_number) || abaSum(e.routing_number) % 10) bad(`entries[${i}].routing_number fails the ABA checksum.`);
    // An ACH entry amount has 10 digits.
    if (int(e.amount_cents, `entries[${i}].amount_cents`, 1) > 9999999999) bad(`entries[${i}].amount_cents is over the ACH field limit.`);
  });
  const hash = es.reduce((t, e) => t + Number(e.routing_number.slice(0, 8)), 0);
  const records = es.length + 4; // file header, batch header, batch control, file control
  return { entry_count: es.length, total_credit_cents: total(es.map(e => e.amount_cents), 'Batch total'),
    entry_hash: String(hash).slice(-10).padStart(10, '0'), record_count: records, block_count: Math.ceil(records / 10) };
}

export function returnRates(q) {
  obj(q, 'Body');
  const n = int(q.debit_entries, 'debit_entries', 1);
  const f = k => { const v = int(q[k], k); return v <= n ? v : bad(`${k} cannot be more than debit_entries.`); };
  const u = f('unauthorized_returns'), a = f('administrative_returns'), t = f('total_returns');
  if (u + a > t) bad('total_returns must include the unauthorized and administrative returns.');
  const rate = (x, pct) => ({ rate_pct: Math.round(x / n * 10000) / 100, threshold_pct: pct, breach: x * 1000 > pct * 10 * n });
  return { unauthorized: rate(u, 0.5), administrative: rate(a, 3), overall: rate(t, 15) };
}

export function reconcile(q) {
  obj(q, 'Body');
  const load = k => {
    const m = new Map();
    arr(q[k], k).forEach((x, i) => {
      obj(x, `${k}[${i}]`);
      if (typeof x.id !== 'string' || !x.id) bad(`${k}[${i}].id is required.`);
      if (m.has(x.id)) bad(`${k} has a duplicate id: ${x.id}.`);
      m.set(x.id, int(x.amount_cents, `${k}[${i}].amount_cents`, -Infinity));
    });
    return m;
  };
  const reg = load('register'), bank = load('bank'), ids = [...reg.keys()];
  return {
    matched: ids.filter(i => bank.get(i) === reg.get(i)),
    amount_mismatches: ids.filter(i => bank.has(i) && bank.get(i) !== reg.get(i)).map(id => ({ id, difference_cents: bank.get(id) - reg.get(id) })),
    missing_in_bank: ids.filter(i => !bank.has(i)),
    unexpected_in_bank: [...bank.keys()].filter(i => !reg.has(i)),
    variance_cents: total([...bank.values()], 'Bank total') - total([...reg.values()], 'Register total') };
}

export function cashForecast(q) {
  obj(q, 'Body');
  let t = int(q.opening_balance_cents, 'opening_balance_cents', -Infinity), prev = '';
  const min = int(q.minimum_balance_cents, 'minimum_balance_cents', -Infinity);
  const flows = arr(q.flows, 'flows');
  if (!flows.length) bad('flows must have at least one item.');
  const daily = flows.map((f, i) => {
    obj(f, `flows[${i}]`); date(f.date, `flows[${i}].date`);
    if (f.date <= prev) bad('flows must be in date order with one entry per date.');
    prev = f.date;
    t = total([t, int(f.amount_cents, `flows[${i}].amount_cents`, -Infinity)], 'Balance');
    return { date: f.date, balance_cents: t };
  });
  const low = daily.reduce((m, d) => Math.min(m, d.balance_cents), Infinity);
  return { daily, lowest_balance_cents: low, shortfall_cents: Math.max(0, min - low), first_breach_date: daily.find(d => d.balance_cents < min)?.date ?? null };
}
