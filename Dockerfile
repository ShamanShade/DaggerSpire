# DaggerSpire API server (accounts, campaigns, live play). Runs on any container host.
FROM node:22-slim
WORKDIR /app
# The workspace layout npm needs; the app's package.json only so the lockfile matches (its dependencies aren't installed).
COPY package.json package-lock.json ./
COPY apps/app/package.json apps/app/package.json
COPY packages/core packages/core
COPY apps/server apps/server
RUN npm ci --workspace @daggerspire/server --omit=dev --ignore-scripts && npm cache clean --force
ENV NODE_ENV=production PORT=8787 DB_PATH=/data/daggerspire.db
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8787
CMD ["node", "apps/server/src/index.ts"]
