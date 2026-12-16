# Build from repository root context so package-lock.json is available for npm workspaces
FROM node:26.15.0-alpine AS build
WORKDIR /workspace

COPY package.json package-lock.json ./
COPY frontend/package.json ./frontend/package.json
COPY cli/package.json ./cli/package.json

RUN npm ci --workspace=frontend

COPY frontend ./frontend
RUN npm run build --workspace=frontend

FROM nginx:1.30-alpine AS runtime

COPY --from=build /workspace/frontend/dist /usr/share/nginx/html
COPY frontend/nginx.conf /etc/nginx/nginx.conf

RUN rm -f /docker-entrypoint.d/10-listen-on-ipv6-by-default.sh \
    && chown -R nginx:nginx /usr/share/nginx/html /var/cache/nginx /var/log/nginx

USER nginx
EXPOSE 8080

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8080/healthz > /dev/null || exit 1

CMD ["nginx", "-g", "daemon off;"]
