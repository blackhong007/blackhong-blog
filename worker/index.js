import essays from '../dist/essays.json' with { type: 'json' };
import { handle } from './community.js';

export default {
  async fetch(request, env, ctx) {
    if (!new URL(request.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    return handle(request, env, ctx, essays);
  }
};
