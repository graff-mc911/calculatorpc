// ChatGPT Sites Worker (Cloudflare Workers-compatible module). Pure: no Node APIs, no dependencies.
// Serves the Vite SPA the way vercel.json did: security headers on every response, per-path cache
// rules, and index.html for app routes (deep links from Supabase emails such as /reset-password).
// Static files go through env.ASSETS when the platform provides it; if the platform serves
// dist/client itself and only calls the Worker for unmatched paths, the embedded index.html is used.

/** Vercel-style source ("/assets/(.*)") → RegExp. */
export function sourceToRegExp(source) {
  return new RegExp(`^${source}$`);
}

/**
 * @param {{ indexHtml: string, securityHeaders: {key:string,value:string}[],
 *           pathHeaders: {source:string, headers:{key:string,value:string}[]}[],
 *           spaRoute: string }} config
 */
export function createHandler(config) {
  const pathRules = config.pathHeaders.map((r) => ({ re: sourceToRegExp(r.source), headers: r.headers }));
  const spaRoute = sourceToRegExp(config.spaRoute);

  const decorate = (res, pathname) => {
    const out = new Response(res.body, res);
    for (const h of config.securityHeaders) out.headers.set(h.key, h.value);
    for (const rule of pathRules) {
      if (rule.re.test(pathname)) for (const h of rule.headers) out.headers.set(h.key, h.value);
    }
    return out;
  };

  const indexResponse = (method, pathname) =>
    decorate(
      new Response(method === 'HEAD' ? null : config.indexHtml, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate' },
      }),
      pathname,
    );

  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      // www.maistro.pro → maistro.pro (one canonical origin for Supabase redirects and CORS)
      if (url.hostname.startsWith('www.')) {
        url.hostname = url.hostname.slice(4);
        return decorate(Response.redirect(url.toString(), 301), url.pathname);
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return decorate(new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } }), url.pathname);
      }
      const pathname = url.pathname;
      if (pathname === '/' || pathname === '/index.html') return indexResponse(request.method, pathname);
      const hasAssets = Boolean(env && env.ASSETS && typeof env.ASSETS.fetch === 'function');
      // Like Vercel: an existing file wins over the rewrite. The rewrite pattern only excludes known
      // extensions, so files such as /vendor/tesseract/worker.min.js or *.wasm.js also match it.
      if (spaRoute.test(pathname)) {
        const fileLike = /\.[A-Za-z0-9]+$/.test(pathname.slice(pathname.lastIndexOf('/') + 1));
        if (fileLike && hasAssets) {
          const res = await env.ASSETS.fetch(request);
          if (res.status !== 404) return decorate(res, pathname);
        }
        return indexResponse(request.method, pathname);
      }

      // A real file (asset, icon, manifest, sw.js, offline.html…): never answer with index.html,
      // or a missing script would be parsed as HTML.
      if (hasAssets) {
        const res = await env.ASSETS.fetch(request);
        return decorate(res, pathname);
      }
      return decorate(new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }), pathname);
    },
  };
}
