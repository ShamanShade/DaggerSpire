# DaggerSpire API server (accounts, campaigns, live play). Runs on any container host.
FROM node:22-slim
WORKDIR /app
# The workspace layout npm needs; the desktop app's package.json only so the lockfile matches (its dependencies aren't installed).
COPY package.json package-lock.json ./
COPY apps/desktop/package.json apps/desktop/package.json
COPY packages/core packages/core
COPY apps/server apps/server
RUN npm ci --workspace @daggerspire/server --omit=dev --ignore-scripts && npm cache clean --force
ENV NODE_ENV=production PORT=8787 DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8787
VOLUME ["/data"]
CMD ["node", "apps/server/src/index.ts"]
