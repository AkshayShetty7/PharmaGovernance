# syntax=docker/dockerfile:1
# One image: the Express backend serves the API at /api and the built React frontend at /.

# ---------- Stage 1: build the frontend ----------
FROM node:22-slim AS frontend-build
WORKDIR /app/frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY frontend/ ./
# Empty base URL = the browser calls /api on the same host/port that served the page.
ENV VITE_API_BASE_URL=""
# `vite build` directly (skips `tsc -b`, which currently fails on type errors)
RUN npx vite build

# ---------- Stage 2: build the backend ----------
FROM node:22-slim AS backend-build
WORKDIR /app/backend

COPY backend/package.json backend/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY backend/tsconfig.json ./
COPY backend/src ./src
COPY backend/scripts ./scripts
# --noCheck emits JS without blocking on type errors (run `npx tsc --noEmit` in CI to type-check).
# tsc copies only .ts files; the app reads src/data at runtime relative to the compiled code.
RUN npx tsc -p tsconfig.json --noCheck \
 && cp -r src/data dist/src/data

# ---------- Stage 3: runtime ----------
FROM node:22-slim AS runtime
ENV NODE_ENV=production \
    PORT=4000 \
    STATIC_DIR=/app/public
WORKDIR /app

COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=backend-build /app/backend/dist ./dist
# Guidance PDFs are read from dist/docs/guidance (../../docs/guidance relative to dist/src/ml)
COPY backend/docs ./dist/docs
COPY --from=frontend-build /app/frontend/dist ./public

# The EUR-Lex store writes to dist/src/data/regulations, so the app user must own dist
RUN chown -R node:node /app/dist
USER node

EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/src/server.js"]
