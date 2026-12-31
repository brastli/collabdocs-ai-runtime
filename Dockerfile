FROM node:22-bookworm-slim AS client
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-fund --no-audit
COPY src src
COPY public public
COPY index.html tsconfig.json vite.config.ts ./
RUN npm run build && npm prune --omit=dev

FROM caddy:2-alpine AS proxy
FROM python:3.12-slim-bookworm
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libstdc++6 && rm -rf /var/lib/apt/lists/*
COPY --from=client /usr/local/bin/node /usr/local/bin/node
COPY --from=proxy /usr/bin/caddy /usr/bin/caddy
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt && useradd -m -u 10001 app && mkdir /data && chown app /data
COPY --from=client /app/node_modules ./node_modules
COPY --from=client /app/dist ./dist
COPY api.py word_import.py sync.mjs serve.py Caddyfile ./
USER app
ENV BROWSER_AI=1 DB_PATH=/data/docs.db SYNC_HOST=127.0.0.1 SYNC_URL=http://127.0.0.1:1234 PORT=10000
EXPOSE 10000
CMD ["python","serve.py"]
