import { normalizeDate, normalizeReceipt, parseAmount, toLegacyPayload } from '../supabase/functions/_shared/receipt/receipt.ts';
import { DEFAULT_MODELS } from '../supabase/functions/_shared/ai/models.ts';
import { handleReceiptRequest } from '../supabase/functions/_shared/receipt/handler.ts';
import { AiProviderError, type AiProvider, type AiRequest } from '../supabase/functions/_shared/ai/provider.ts';
import type { UsageRecord } from '../supabase/functions/_shared/ai/router.ts';
import {
  compareReceipts,
  findDuplicates,
  merchantsSimilar,
  normalizeMerchant,
  normalizeReceiptNumber,
  sha256Hex,
} from '../src/core/receipts/dedupe.ts';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));
const today = '2026-12-08';

// ---- parsing ----
ok(parseAmount('17,59 €') === 17.59, 'EU decimal comma');
ok(parseAmount('1.234,56') === 1234.56 && parseAmount('1,234.56') === 1234.56, 'thousand separators');
ok(parseAmount(17.594) === 17.59, 'number rounded to cents');
ok(parseAmount('abc') === null && parseAmount(null) === null, 'junk → null');
ok(normalizeDate('18/09/2026') === '2026-09-18', 'DD/MM/YYYY');
ok(normalizeDate('05.11.26') === '2026-11-05', 'DD.MM.YY');
ok(normalizeDate('2026-02-30') === '' && normalizeDate('31/02/2026') === '', 'impossible dates rejected');
ok(normalizeDate('2026-12-01T10:22:00') === '2026-12-01', 'time stripped');

// ---- normalisation + checks ----
const good = {
  is_receipt: true, merchant: 'LEROY MERLIN ESPAÑA S.L.U.', merchant_tax_id: 'B84818442', date: '2026-12-05',
  receipt_number: 'T-0042/1188', currency: 'eur', total: '121,00', net: 100,
  taxes: [{ rate: 21, base: 100, amount: 21 }], payment_method: 'card', category: 'materials',
  items: [{ name: 'Cemento cola 25kg', quantity: 4, total: 60.5 }, { name: 'Llana', quantity: 1, total: 60.5 }],
  confidence: 'high',
};
const n = normalizeReceipt(good, today)!;
ok(n && n.warnings.length === 0, 'consistent receipt → no warnings');
ok(n.receipt.total === 121 && n.receipt.currency === 'EUR', 'total parsed, currency upper-cased');
const w = (o: Record<string, unknown>) => normalizeReceipt({ ...good, ...o }, today)!.warnings;
ok(w({ total: 130 }).includes('items_sum_mismatch'), 'items sum ≠ total flagged');
ok(w({ total: 130 }).includes('tax_mismatch'), 'base + VAT ≠ total flagged');
ok(w({ date: '2027-01-15' }).includes('date_in_future'), 'future date flagged');
ok(w({ date: '2015-01-01' }).includes('date_too_old'), 'very old date flagged');
ok(w({ total: null }).includes('no_total'), 'missing total flagged');
ok(w({ is_receipt: false }).includes('not_a_receipt'), 'non-receipt flagged');
ok(w({ confidence: 'nonsense' }).includes('low_confidence'), 'unknown confidence → low');
ok(normalizeReceipt({ ...good, merchant: 'Calle Mayor 5' }, today)!.receipt.merchant === '', 'address is not a merchant');
ok(normalizeReceipt({ ...good, category: 'food', payment_method: 'bitcoin' }, today)!.receipt.category === 'other', 'unknown category → other');
ok(normalizeReceipt({ ...good, payment_method: 'bitcoin' }, today)!.receipt.payment_method === '', 'unknown payment → empty');
ok(normalizeReceipt('x', today) === null && normalizeReceipt([], today) === null, 'non-object rejected');
const legacy = toLegacyPayload(n.receipt, n.warnings);
ok(legacy.total_amount === 121 && legacy.vat_amount === 21 && legacy.amount_net === 100 && legacy.vat_rate === 21, 'legacy payload amounts');
ok(legacy.items.startsWith('Cemento cola 25kg: 60.5'), 'legacy items text');

// ---- handler with fake provider ----
class FakeProvider implements AiProvider {
  name = 'fake';
  model = 'gpt-5-mini';
  last?: AiRequest;
  constructor(private behaviour: 'ok' | 'timeout' | 'junk' = 'ok') {}
  async complete(req: AiRequest) {
    this.last = req;
    if (this.behaviour === 'timeout') throw new AiProviderError('timeout', 't');
    return { json: this.behaviour === 'junk' ? 'nope' : good, model: this.model, inputTokens: 1200, outputTokens: 300 };
  }
}
const img = `data:image/jpeg;base64,${Buffer.alloc(3000, 1).toString('base64')}`;
async function run(input: Record<string, unknown>, behaviour: 'ok' | 'timeout' | 'junk' = 'ok', plan: 'pro' | 'none' = 'pro', today_ = 0) {
  const usage: UsageRecord[] = [];
  const provider = new FakeProvider(behaviour);
  const out = await handleReceiptRequest(input, {
    provider, plan, today, counters: { lastMinute: 0, today: today_, monthCostMicros: 0 },
    recordUsage: async (u) => { usage.push(u); },
  });
  return { out, usage, provider };
}
{
  const { out, usage, provider } = await run({ imageBase64: img });
  ok(out.status === 200 && 'ok' in out.body && out.body.data.merchant.startsWith('LEROY'), 'recognised receipt returned');
  ok(usage.length === 1 && usage[0].mode === 'receipt' && usage[0].status === 'ok' && usage[0].cost_micros > 0, 'usage recorded with cost');
  ok(provider.last?.imageDetail === 'high' && provider.last.schemaName === 'maistro_receipt', 'high-detail image + receipt schema');
  ok(!JSON.stringify(usage).includes('base64'), 'usage has no image data');
  ok(provider.last?.model === DEFAULT_MODELS.vision && usage[0].tier === 'vision', 'receipts use the vision model tier');
}
{
  const raw = Buffer.alloc(3000, 1).toString('base64');
  const { out } = await run({ imageBase64: raw, mimeType: 'image/png' });
  ok(out.status === 200, 'raw base64 + mimeType accepted (current client)');
}
ok((await run({ imageUrl: 'http://169.254.169.254/latest' })).out.status === 400, 'imageUrl rejected (no server-side fetch of arbitrary URLs)');
ok((await run({})).out.status === 400, 'missing image rejected');
{
  const provider = new FakeProvider('ok');
  const out = await handleReceiptRequest({ imageBase64: img }, { provider, plan: 'pro', today, counters: { lastMinute: 0, today: 0, monthCostMicros: 0 }, globalBlocked: true, recordUsage: async () => {} });
  ok(out.status === 429 && !provider.last, 'global AI budget reached → receipts stop too');
}
{
  const provider = new FakeProvider('ok');
  const c = { lastMinute: 0, today: 0, monthCostMicros: 0 };
  const out = await handleReceiptRequest({ imageBase64: img }, { provider, plan: 'pro', today, counters: c, quota: { receipt_scans: { used: 50, limit: 50 }, ai_requests: { used: 0, limit: 200 } }, recordUsage: async () => {} });
  ok(out.status === 429 && 'error' in out.body && out.body.error === 'quota_receipts' && !provider.last, '50 of 50 scans used → 429 quota_receipts');
  const ok2 = await handleReceiptRequest({ imageBase64: img }, { provider: new FakeProvider('ok'), plan: 'pro', today, counters: c, quota: { receipt_scans: { used: 10, limit: 75 }, ai_requests: { used: 200, limit: 200 } }, recordUsage: async () => {} });
  ok(ok2.status === 200, 'scan allowed under its quota even when AI requests are used up');
}
{
  const c = { lastMinute: 0, today: 0, monthCostMicros: 0 };
  const provider = new FakeProvider('ok');
  const busy = await handleReceiptRequest({ imageBase64: img }, { provider, plan: 'pro', today, counters: c, slots: { acquire: async () => null, release: async () => {} }, recordUsage: async () => {} });
  ok(busy.status === 503 && !provider.last, 'receipts: no free slot → 503 busy, model not called');
  const released: string[] = [];
  const done = await handleReceiptRequest({ imageBase64: img }, { provider: new FakeProvider('ok'), plan: 'pro', today, counters: c, slots: { acquire: async () => 'r1', release: async (s) => void released.push(s) }, recordUsage: async () => {} });
  ok(done.status === 200 && released.join() === 'r1', 'receipts: slot released after the scan');
}
ok((await run({ imageBase64: 'data:text/html;base64,PGh0bWw+' })).out.status === 400, 'non-image rejected');
ok((await run({ imageBase64: `data:image/jpeg;base64,${Buffer.alloc(5 * 1024 * 1024).toString('base64')}` })).out.status === 400, 'image > 4 MB rejected');
{
  const { out, usage } = await run({ imageBase64: img }, 'ok', 'none');
  ok(out.status === 402 && usage.length === 0, 'no subscription → 402, model not called');
}
ok((await run({ imageBase64: img }, 'ok', 'pro', 150)).out.status === 429, 'daily limit → 429');
{
  const { out, usage } = await run({ imageBase64: img }, 'timeout');
  ok(out.status === 504 && usage[0].status === 'timeout', 'timeout → 504 and logged');
}
{
  const { out, usage } = await run({ imageBase64: img }, 'junk');
  ok(out.status === 502 && usage[0].status === 'invalid_output', 'invalid output → 502 and logged');
}

// ---- duplicates ----
ok(normalizeMerchant('Leroy Merlin España, S.L.U.') === 'leroy merlin espana', 'merchant normalised');
ok(normalizeReceiptNumber('T-0042/1188') === 'T00421188'.replace(/^0+/, ''), 'receipt number normalised');
ok(merchantsSimilar('LEROY MERLIN', 'Leroy Merlin Alcobendas') && !merchantsSimilar('Lidl', 'Aldi'), 'merchant similarity');
const saved = [
  { id: 'a', merchant: 'Leroy Merlin', date: '2026-12-05', total: 121, receiptNumber: 'T-0042/1188' },
  { id: 'b', merchant: 'Mercadona', date: '2026-12-05', total: '17,59' },
  { id: 'c', merchant: 'Leroy Merlin', date: '2026-12-07', total: 121 },
  { id: 'd', merchant: 'Bricomart', date: '2026-12-05', total: 121 },
  { id: 'e', merchant: 'Leroy Merlin', date: '2026-12-20', total: 121 },
  { id: 'f', merchant: 'Leroy Merlin', date: '2026-12-05', total: 121.01 },
];
const cand = { merchant: 'LEROY MERLIN ESPAÑA S.L.U.', date: '2026-12-05', total: '121,00', receiptNumber: 'T 0042 1188' };
const d = findDuplicates(cand, saved);
ok(d[0]?.item.id === 'a' && d[0].level === 'exact', 'same merchant + receipt number → exact, ranked first');
ok(d.some((x) => x.item.id === 'c' && x.level === 'possible'), 'same amount 2 days apart → possible');
ok(!d.some((x) => x.item.id === 'd'), 'same amount, different shop → not a duplicate');
ok(!d.some((x) => x.item.id === 'e'), 'more than 3 days apart → not a duplicate');
ok(!d.some((x) => x.item.id === 'f'), 'one cent difference → not a duplicate');
ok(compareReceipts({ merchant: 'Mercadona', date: '2026-12-05', total: 17.59 }, saved[1])?.level === 'likely', 'same day, amount, shop → likely');
ok(compareReceipts({ merchant: '', date: '2026-12-06', total: 17.59 }, saved[1])?.level === 'possible', 'unknown merchant, same amount → possible');
ok(compareReceipts({ merchant: 'x', date: null, total: 1, fileSha256: 'abc' }, { merchant: 'y', date: null, total: 2, fileSha256: 'abc' })?.level === 'exact', 'same file hash → exact');
ok(findDuplicates({ ...cand, id: 'a' }, saved).every((x) => x.item.id !== 'a'), 'record is not its own duplicate');
ok((await sha256Hex(new TextEncoder().encode('abc'))) === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'sha256 known vector');

if (failed) { console.error(`\n${failed} failed, ${passed} passed`); process.exit(1); }
console.log(`\nAll receipt checks passed (${passed})`);
