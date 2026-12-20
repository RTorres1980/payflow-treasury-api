import test from 'node:test';
import assert from 'node:assert/strict';
import * as p from '../payflow.mjs';
import { makeServer } from '../server.mjs';
const no = f => assert.throws(f, p.Invalid);

test('routing', () => {
  assert.equal(p.validateRouting({ routing_number: '123456780' }).valid, true);
  assert.equal(p.validateRouting({ routing_number: '123456789' }).valid, false);
  assert.equal(p.validateRouting({ routing_number: '000000000' }).valid, false);
  no(() => p.validateRouting({ routing_number: '12345' })); no(() => p.validateRouting(null));
});
test('funding dates', () => {
  const q = { pay_date: '2027-01-19', credit_lead_banking_days: 2, debit_lead_banking_days: 4, net_pay_cents: 1, tax_liability_cents: 2, holidays: ['2027-01-18'] };
  assert.deepEqual(p.fundingSchedule(q), { pay_date: '2027-01-19', credit_file_date: '2027-01-14', funding_debit_date: '2027-01-12', total_funding_cents: 3 });
  no(() => p.fundingSchedule({ ...q, pay_date: '2027-01-18' })); no(() => p.fundingSchedule({ ...q, pay_date: '2027-02-30' }));
  no(() => p.fundingSchedule({ ...q, debit_lead_banking_days: 1 })); no(() => p.fundingSchedule({ ...q, net_pay_cents: 1.5 }));
});
test('ACH totals', () => {
  const e = { routing_number: '123456780', amount_cents: 100 };
  assert.equal(p.achPreview({ entries: Array(6).fill(e) }).block_count, 1);
  assert.equal(p.achPreview({ entries: Array(7).fill(e) }).block_count, 2);
  assert.equal(p.achPreview({ entries: Array(900).fill(e) }).entry_hash, '1111110200');
  no(() => p.achPreview({ entries: [{ ...e, routing_number: '123456789' }] })); no(() => p.achPreview({ entries: [] }));
});
test('return rates: exactly at the level is not a breach', () => {
  const r = u => p.returnRates({ debit_entries: 2000, unauthorized_returns: u, administrative_returns: 60, total_returns: 300 });
  assert.equal(r(10).unauthorized.breach, false); assert.equal(r(11).unauthorized.breach, true);
  assert.equal(r(10).administrative.breach, false); assert.equal(r(10).overall.breach, false);
  no(() => p.returnRates({ debit_entries: 0, unauthorized_returns: 0, administrative_returns: 0, total_returns: 0 }));
});
test('reconcile and forecast', () => {
  assert.equal(p.reconcile({ register: [], bank: [] }).variance_cents, 0);
  no(() => p.reconcile({ register: [{ id: 'a', amount_cents: 1 }, { id: 'a', amount_cents: 1 }], bank: [] }));
  const f = p.cashForecast({ opening_balance_cents: 100, minimum_balance_cents: 10, flows: [{ date: '2027-01-12', amount_cents: -90 }] });
  assert.equal(f.first_breach_date, null); assert.equal(f.shortfall_cents, 0);
  no(() => p.cashForecast({ opening_balance_cents: 1, minimum_balance_cents: 1, flows: [{ date: '2027-01-12', amount_cents: 1 }, { date: '2027-01-11', amount_cents: 1 }] }));
});
test('HTTP errors', async t => {
  const s = makeServer('k'); await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => s.close());
  const u = `http://127.0.0.1:${s.address().port}`, go = (path, o = {}) => fetch(u + path, { method: 'POST', headers: { 'X-API-Key': 'k' }, body: '{}', ...o }).then(r => r.status);
  const v = '/v1/routing-numbers/validate';
  assert.equal(await go(v, { headers: {} }), 401); assert.equal(await go(v), 422); assert.equal(await go(v, { body: '{' }), 422);
  assert.equal(await go('/nope'), 404); assert.equal(await go('/constructor'), 404); assert.equal(await go(v, { method: 'GET', body: undefined }), 405);
  assert.equal(await go(v, { body: '{"routing_number":"123456780"}' }), 200);
});
