import { createSourceHandler } from './source-api.mjs';

export default {
  fetch(request, env = {}) {
    return createSourceHandler({ allowedOrigins: env.ALLOWED_ORIGINS })(request);
  },
};
