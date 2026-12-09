import { readFileSync } from 'node:fs';
// Mocks the Supabase REST/Auth API in Playwright so UI can be checked without a live backend.
// Data here is synthetic. Not used in production.
export const SUPABASE_REF = 'dnqudrucyypmfuskyfjw';
const USER = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'test.master@example.com',
  aud: 'authenticated',
  role: 'authenticated',
  user_metadata: { full_name: 'Тест Майстер' },
  app_metadata: { provider: 'email' },
  created_at: '2026-01-01T00:00:00Z',
};

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

export function fakeSession() {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: USER.id, exp, role: 'authenticated' })}.sig`;
  return { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: USER };
}

const y = new Date().getFullYear();
const mo = String(new Date().getMonth() + 1).padStart(2, '0');
const TABLES = {
  invoices: [
    { id: 'i1', status: 'paid', date: `${y}-${mo}-03`, total_gross: 2450, document_number: '2026-014', client_name: 'Олександр Коваль', created_at: `${y}-${mo}-03` },
    { id: 'i2', status: 'sent', date: `${y}-${mo}-10`, total_gross: 1260, document_number: '2026-015', client_name: 'Марія Шевченко', created_at: `${y}-${mo}-10` },
    { id: 'i3', status: 'paid', date: `${y}-02-11`, total_gross: 3100, document_number: '2026-004', client_name: 'Ірина Петренко', created_at: `${y}-02-11` },
  ],
  expense_documents: [
    { id: 'e1', total_amount: 128.5, document_date: `${y}-${mo}-14`, created_at: `${y}-${mo}-14` },
    { id: 'e2', total_amount: 640, document_date: `${y}-02-15`, created_at: `${y}-02-15` },
  ],
  projects: [
    { id: 'p1', user_id: USER.id, name: 'Квартира, вул. Шевченка, 12', address: 'Мадрид', status: 'in_progress', currency: 'EUR', expense_budget: 0, created_at: `${y}-01-02`, updated_at: `${y}-01-02` },
    { id: 'p2', user_id: USER.id, name: 'Ванна кімната, вул. Франка, 8', address: null, status: 'draft', currency: 'EUR', expense_budget: 0, created_at: `${y}-01-05`, updated_at: `${y}-01-05` },
  ],
  clients: [{ id: 'c1', name: 'Олександр Коваль', address: 'Мадрид', user_id: USER.id }],
  company_profile: { company_name: 'MAISTRO Renovation S.L.' },
  subscriptions: { status: 'active', plan: 'monthly' },
  app_owners: [],
};

/**
 * opts.loggedIn (default true): seed a session in localStorage.
 * opts.auth: overrides for auth endpoints, e.g. { token: {status, json}, signup: {...} }.
 * Every auth call is recorded in opts.calls (if given) as "METHOD /path".
 */
const VERCEL = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
// upgrade-insecure-requests would turn the local http preview into https; it is a no-op on Vercel (https).
export const PRODUCTION_CSP = VERCEL.headers
  .find((h) => h.source === '/(.*)')
  .headers.find((h) => h.key === 'Content-Security-Policy')
  .value.split('; ')
  .filter((d) => d !== 'upgrade-insecure-requests')
  .join('; ');

export async function enforceProductionCsp(page) {
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      setTimeout(() => {
        throw new Error(`CSP violation: ${e.violatedDirective} blocked ${e.blockedURI || 'inline'}`);
      });
    });
  });
  await page.route(
    (url) => url.hostname === 'localhost' || url.hostname === '127.0.0.1',
    async (route) => {
      if (route.request().resourceType() !== 'document') return route.fallback();
      const res = await route.fetch();
      return route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': PRODUCTION_CSP } });
    },
  );
}

export async function installSupabaseMock(page, opts = {}) {
  const { loggedIn = true, auth = {}, calls, functions = {} } = opts;
  // opts.stateful: keep an in-memory copy of the tables so inserts/updates show up in later reads.
  const store = opts.stateful ? { ...structuredClone(TABLES), ...structuredClone(opts.tables || {}) } : null;
  const session = fakeSession();
  // Every flow runs under the production Content-Security-Policy from vercel.json; any violation
  // becomes a page error, which each flow already asserts to be zero. (opts.csp === false to skip)
  if (opts.csp !== false) await enforceProductionCsp(page);
  await page.addInitScript(
    ([key, s, li, lang]) => {
      if (li) localStorage.setItem(key, JSON.stringify(s));
      else localStorage.removeItem(key);
      localStorage.setItem('cpc-onboarded', '1');
      // flows assert Ukrainian texts; opts.language === null → let the app detect the device language
      if (lang && !localStorage.getItem('language')) localStorage.setItem('language', lang);
    },
    [`sb-${SUPABASE_REF}-auth-token`, session, loggedIn, opts.language === undefined ? 'uk' : opts.language],
  );
  await page.route(`https://${SUPABASE_REF}.supabase.co/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/auth/v1/')) {
      const name = url.pathname.replace('/auth/v1/', '').split('/')[0];
      calls?.push(`${route.request().method()} /auth/v1/${name}`);
      if (auth[name]) return route.fulfill(auth[name]);
      if (name === 'user') {
        const req = route.request();
        if (req.method() === 'PUT') {
          const body = JSON.parse(req.postData() || '{}');
          return route.fulfill({ json: { ...session.user, user_metadata: { ...session.user.user_metadata, ...(body.data || {}) } } });
        }
        return route.fulfill({ json: session.user });
      }
      if (name === 'logout') return route.fulfill({ status: 204, body: '' });
      if (name === 'recover' || name === 'resend') return route.fulfill({ json: {} });
      return route.fulfill({ json: session });
    }
    if (url.pathname.startsWith('/storage/v1/')) {
      calls?.push(`${route.request().method()} ${url.pathname.split('/').slice(0, 6).join('/')}`);
      if (opts.storageMissing) return route.fulfill({ status: 404, json: { statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' } });
      if (url.pathname.includes('/object/sign/') && route.request().method() === 'POST') {
        const objectPath = url.pathname.split('/object/sign/')[1] || 'x';
        return route.fulfill({ json: { signedURL: `/object/sign/${objectPath}?token=t` } });
      }
      if (route.request().method() === 'GET' && url.pathname.startsWith('/storage/v1/object/')) {
        return route.fulfill({ status: 200, contentType: 'image/jpeg', body: Buffer.from('FAKEJPEG') });
      }
      if (route.request().method() === 'DELETE') return route.fulfill({ json: [] });
      return route.fulfill({ json: { Key: url.pathname, Id: 'obj' } });
    }
    const fn = url.pathname.match(/^\/functions\/v1\/([a-z-]+)/);
    if (fn) {
      calls?.push(`${route.request().method()} /functions/v1/${fn[1]}`);
      const h = functions[fn[1]];
      if (typeof h === 'function') return route.fulfill(await h(route.request()));
      if (h) return route.fulfill(h);
      return route.fulfill({ status: 404, json: { error: 'not_found' } });
    }
    // opts.rpc: { name: response | (request) => response } for /rest/v1/rpc/<name>
    const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)/);
    if (rpc && opts.rpc?.[rpc[1]]) {
      calls?.push(`POST /rest/v1/rpc/${rpc[1]}`);
      const h = opts.rpc[rpc[1]];
      return route.fulfill(typeof h === 'function' ? await h(route.request()) : h);
    }
    if (rpc) return route.fulfill({ json: false });
    const m = url.pathname.match(/^\/rest\/v1\/([a-z_]+)/);
    if (m && store) return route.fulfill(handleStateful(store, m[1], url, route.request(), calls, opts.reject));
    if (m) {
      if (route.request().method() !== 'GET') {
        calls?.push(`${route.request().method()} /rest/v1/${m[1]}`);
        const body = JSON.parse(route.request().postData() || '{}');
        return route.fulfill({ status: 201, json: { id: `new-${Date.now()}`, ...body } });
      }
      const data = TABLES[m[1]];
      const accept = route.request().headers()['accept'] || '';
      const single = accept.includes('vnd.pgrst.object');
      if (data === undefined) return route.fulfill({ json: single ? null : [] });
      if (single) return route.fulfill({ json: Array.isArray(data) ? data[0] ?? null : data });
      return route.fulfill({ json: Array.isArray(data) ? data : [data] });
    }
    if (url.pathname.startsWith('/rest/v1/rpc/')) return route.fulfill({ json: false });
    return route.fulfill({ status: 200, json: {} });
  });
  // stateful mode: the live store, so a test can simulate server-side changes (e.g. a webhook)
  return store;
}

/** Minimal PostgREST emulation: eq/is/gte/lte filters, insert, update, delete. Synthetic data only. */
function matches(row, url) {
  for (const [k, v] of url.searchParams) {
    if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k)) continue;
    const val = row[k];
    if (v.startsWith('eq.') && String(val) !== v.slice(3)) return false;
    if (v === 'is.null' && val != null) return false;
    if (v === 'not.is.null' && val == null) return false;
    if (v.startsWith('lt.') && !(val < Number(v.slice(3)))) return false;
    if (v.startsWith('gte.') && !(val >= v.slice(4))) return false;
    if (v.startsWith('lte.') && !(val <= v.slice(4))) return false;
    if (v.startsWith('in.(')) {
      const list = v.slice(4, -1).split(',').map((x) => x.replace(/^"|"$/g, ''));
      if (!list.includes(String(val))) return false;
    }
  }
  return true;
}

function handleStateful(store, table, url, req, calls, reject = {}) {
  const method = req.method();
  const single = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
  if (method !== 'GET') calls?.push(`${method} /rest/v1/${table}`);
  if (!Array.isArray(store[table])) store[table] = store[table] ? [store[table]] : [];
  const rows = store[table];
  const out = (data) => ({ status: method === 'POST' ? 201 : 200, json: single ? (data[0] ?? null) : data });
  if (method === 'GET') {
    if (reject[table]) return reject[table];
    return out(rows.filter((r) => matches(r, url)));
  }
  const body = JSON.parse(req.postData() || '{}');
  const key = `${method} ${table}`;
  if (typeof reject[key] === 'function') {
    const r = reject[key](body);
    if (r) return r;
  } else if (reject[key]) return reject[key];
  const now = new Date().toISOString();
  if (method === 'POST') {
    const list = (Array.isArray(body) ? body : [body]).map((b, i) => ({
      id: `${table}-${rows.length + i + 1}`,
      owner_id: USER.id,
      created_at: now,
      updated_at: now,
      deleted_at: null,
      done: false,
      ...b,
    }));
    rows.push(...list);
    return out(list);
  }
  const hit = rows.filter((r) => matches(r, url));
  if (method === 'PATCH') {
    for (const r of hit) {
      // emulate the status-history trigger from migration 20261208120000
      if (table === 'projects' && body.status && body.status !== r.status) {
        if (!Array.isArray(store.project_status_history)) store.project_status_history = [];
        store.project_status_history.push({
          id: `h-${store.project_status_history.length + 1}`,
          project_id: r.id,
          from_status: r.status,
          to_status: body.status,
          changed_at: now,
        });
      }
      Object.assign(r, body, { updated_at: now });
    }
    return out(hit);
  }
  if (method === 'DELETE') {
    store[table] = rows.filter((r) => !hit.includes(r));
    return out(hit);
  }
  return { status: 405, json: {} };
}
