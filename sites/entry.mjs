// Built by scripts/build-sites.mjs into dist/server/index.js; __SITES_CONFIG__ is inlined at build time.
import { createHandler } from './handler.mjs';

/* global __SITES_CONFIG__ */
const handler = createHandler(__SITES_CONFIG__);

export default {
  fetch(request, env, ctx) {
    return handler.fetch(request, env, ctx);
  },
};
