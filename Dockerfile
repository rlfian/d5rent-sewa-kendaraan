# DriveFive: image aplikasi (frontend React hasil build + backend Express).
# Tahap 1 membangun frontend, tahap 2 hanya berisi dependency produksi.

# ---------- Tahap 1: build frontend ----------
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js ./
COPY src ./src
COPY public ./public
RUN npm run build

# ---------- Tahap 2: runtime ----------
FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server ./server
COPY database ./database
COPY public ./public
COPY --from=build /app/dist ./dist

# Jalankan sebagai user non-root bawaan image node.
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "server/start.js"]
