# One container: builds the React app, then runs the NestJS API that also serves it.
FROM node:20-bookworm-slim AS client
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN CI=true npm run build

FROM node:20-bookworm-slim AS server
# better-sqlite3 compiles from source here, so it needs a C++ toolchain and Python.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci
COPY server/ ./
RUN npm run build && npm prune --omit=dev

FROM node:20-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=4000 DB_FILE=/data/app.db CLIENT_BUILD_DIR=/app/client/build
COPY --from=server /app/server ./server
COPY --from=client /app/client/build ./client/build
RUN mkdir -p /data
WORKDIR /app/server
EXPOSE 4000
CMD ["node", "dist/src/main.js"]
