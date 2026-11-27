# The default image serves the full app. Use --target api for an API-only image.
FROM node:24-alpine AS api
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    SERVE_UI=0
WORKDIR /app
COPY --chown=node:node server/node.mjs server/source-api.mjs server/site-handler.mjs ./server/
COPY --chown=node:node dist/vbpl.js ./dist/vbpl.js
USER node
EXPOSE 8787
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/healthz',{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/node.mjs"]

FROM api AS full
ENV SERVE_UI=1
COPY --chown=node:node dist/ ./dist/
