import essays from '../../dist/essays.json' with { type: 'json' };
import { handle } from '../../worker/community.js';

export function onRequest(context) {
  return handle(context.request, context.env, context, essays);
}
