FROM node:24-alpine AS builder
WORKDIR /workspace
COPY package*.json ./
RUN npm ci --include=dev --no-audit --no-fund
COPY tsconfig.json vite.config.ts index.html ./
COPY client ./client
COPY public ./public
COPY shared ./shared
COPY server ./server
RUN npm run build

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data && chmod 700 /data
COPY --from=builder /workspace/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/server.cjs"]
