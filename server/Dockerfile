# Multi-stage Dockerfile compatible with both AMD64 and Oracle Cloud ARM64 (Ampere A1)
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY data ./data

# Runs as the unprivileged "node" user (uid 1000), which must own the portrait
# folder; with the bind mount in docker-compose.yml that is the host folder.
RUN mkdir -p /app/data/portraits && chown -R node:node /app/data
USER node

EXPOSE 3001
CMD ["node", "dist/index.js"]
