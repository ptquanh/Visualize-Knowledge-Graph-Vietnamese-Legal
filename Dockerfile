# Railway detects this Dockerfile at the repository root. PORT is supplied by the host.
FROM node:24-alpine
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    ALLOWED_ORIGINS=https://ptquanh.github.io
WORKDIR /app
COPY --chown=node:node server/node.mjs server/source-api.mjs ./server/
COPY --chown=node:node dist/vbpl.js ./dist/vbpl.js
USER node
CMD ["node", "server/node.mjs"]
