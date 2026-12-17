// Two accounts on a REAL local Supabase stack (GoTrue + PostgREST + Storage + Postgres RLS), not the mock.
// Each account sees only its own rows and documents. Synthetic data only; fresh e-mails on every run.
// Usage: SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=<local anon key> node e2e/local-isolation.mjs
// Refuses to run against anything but localhost, so it can never touch a hosted project.
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const anon = process.env.SUPABASE_ANON_KEY;
if (!anon) throw new Error('SUPABASE_ANON_KEY is required (local stack key from `supabase status`)');
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) throw new Error(`local stack only, got ${url}`);

let failed = 0;
let passed = 0;
const check = (c, m) => (c ? (passed++, console.log(`OK: ${m}`)) : (failed++, console.error(`FAIL: ${m}`)));
const run = Date.now().toString(36);

async function account(tag) {
  const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const email = `iso-${tag}-${run}@example.test`;
  const { data, error } = await sb.auth.signUp({ email, password: 'Test1234pass', options: { data: { full_name: `Тест ${tag}` } } });
  if (error || !data.session) throw new Error(`signup ${tag}: ${error?.message || 'no session (email confirmation on?)'}`);
  return { sb, id: data.user.id, email };
}

const A = await account('a');
const B = await account('b');
check(A.id !== B.id, 'two separate accounts signed up through Supabase Auth');

// --- A creates an object with an estimate, a client, an expense and a document -------------------
const ins = async (who, table, row) => {
  const { data, error } = await who.sb.from(table).insert(row).select('*').single();
  if (error) throw new Error(`${table}: ${error.message}`);
  return data;
};
const client = await ins(A, 'clients', { user_id: A.id, name: 'Клієнт А (синтетичний)' });
const proj = await ins(A, 'projects', { user_id: A.id, name: 'Об’єкт А (синтетичний)', client_id: client.id, currency: 'EUR' });
await ins(A, 'project_work_items', { project_id: proj.id, user_id: A.id, title: 'Стяжка', quantity: 15.12, unit: 'm2', unit_price: 12 });
await ins(A, 'project_expenses', { project_id: proj.id, user_id: A.id, title: 'Цемент', amount: 48.9 });
await ins(A, 'receipts', { user_id: A.id, title: 'Чек А', amount: 10 });
const path = `${A.id}/${proj.id}/estimate/${run}.pdf`;
const pdf = new Blob([Buffer.from('%PDF-1.4\n% synthetic test document\n')], { type: 'application/pdf' });
const up = await A.sb.storage.from('project-files').upload(path, pdf, { contentType: 'application/pdf' });
check(!up.error, `A uploads a PDF to the private project-files bucket (${up.error?.message || 'ok'})`);
const file = await ins(A, 'project_files', { owner_id: A.id, project_id: proj.id, category: 'estimate', storage_path: path, original_name: 'Кошторис.pdf', mime_type: 'application/pdf', size_bytes: pdf.size });
const signedA = await A.sb.storage.from('project-files').createSignedUrl(path, 60);
check(!!signedA.data?.signedUrl, 'A can open own document via signed URL');

// --- B sees none of it ------------------------------------------------------------------------------
for (const t of ['projects', 'clients', 'project_work_items', 'project_expenses', 'receipts', 'project_files', 'subscriptions']) {
  const { data, error } = await B.sb.from(t).select('*');
  const leaked = (data || []).filter((r) => r.user_id === A.id || r.owner_id === A.id);
  check(!error && leaked.length === 0, `B reads ${t}: no rows of A (${error?.message || `${leaked.length} of A, ${data.length} total`})`);
}
const byId = await B.sb.from('projects').select('id').eq('id', proj.id);
check(byId.data?.length === 0, 'B cannot fetch A’s object by its id');
const upd = await B.sb.from('projects').update({ name: 'hacked' }).eq('id', proj.id).select('id');
check((upd.data || []).length === 0, 'B cannot rename A’s object');
const del = await B.sb.from('projects').delete().eq('id', proj.id).select('id');
check((del.data || []).length === 0, 'B cannot delete A’s object');
const idor = await B.sb.from('project_work_items').insert({ project_id: proj.id, user_id: B.id, title: 'x', quantity: 1, unit_price: 1 });
check(!!idor.error, `B cannot attach a work item to A’s object (${idor.error?.code || 'inserted!'})`);
const steal = await B.sb.from('project_work_items').insert({ project_id: proj.id, user_id: A.id, title: 'x', quantity: 1, unit_price: 1 });
check(!!steal.error, 'B cannot write rows in A’s name');

const dl = await B.sb.storage.from('project-files').download(path);
check(!!dl.error && !dl.data, 'B cannot download A’s document');
const sg = await B.sb.storage.from('project-files').createSignedUrl(path, 60);
check(!sg.data?.signedUrl, 'B cannot create a signed URL for A’s document');
const ls = await B.sb.storage.from('project-files').list(`${A.id}/${proj.id}/estimate`);
check((ls.data || []).length === 0, 'B cannot list A’s storage folder');
const plant = await B.sb.storage.from('project-files').upload(`${A.id}/${proj.id}/estimate/planted.pdf`, pdf, { contentType: 'application/pdf' });
check(!!plant.error, 'B cannot upload into A’s folder');
const rm = await B.sb.storage.from('project-files').remove([path]);
const still = await A.sb.storage.from('project-files').download(path);
check((rm.data || []).length === 0 && !!still.data, 'B cannot delete A’s document; A still has it');

// --- and the other way round: A doesn't see B -----------------------------------------------------
await ins(B, 'projects', { user_id: B.id, name: 'Об’єкт Б (синтетичний)', currency: 'EUR' });
const aSees = await A.sb.from('projects').select('name');
check(aSees.data?.length === 1 && aSees.data[0].name === 'Об’єкт А (синтетичний)', 'A sees only own object, not B’s');
const anonSb = createClient(url, anon, { auth: { persistSession: false } });
const anonRows = await anonSb.from('projects').select('id');
check((anonRows.data || []).length === 0, 'signed-out visitor sees no objects');
check(file.owner_id === A.id, 'document row owned by A');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
