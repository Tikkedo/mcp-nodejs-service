# Imagen del servidor MCP remoto (modo HTTP).
# Contexto de build: la carpeta que contiene este repo (la de infra lo construye desde sdk/):
#   docker build -f mcp-nodejs-service/Dockerfile -t tikkedo-mcp .
# @tikkedo/node se instala desde npm.
FROM node:24-alpine AS build
RUN npm install -g pnpm@10.12.1
WORKDIR /src
COPY mcp-nodejs-service/ mcp-nodejs-service/
WORKDIR /src/mcp-nodejs-service
RUN pnpm install --frozen-lockfile && pnpm build && pnpm prune --prod

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /src/mcp-nodejs-service/package.json ./
COPY --from=build /src/mcp-nodejs-service/node_modules ./node_modules
COPY --from=build /src/mcp-nodejs-service/dist ./dist
USER node
EXPOSE 8094
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8094/health || exit 1
CMD ["node", "dist/cli.js", "--http", "--host", "0.0.0.0", "--port", "8094"]
