FROM node:22-alpine AS builder

WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
ARG VITE_RECOVERY_CONTACT=
ARG VITE_SYNC_SOFT_MS=
ARG VITE_SYNC_HARD_MS=
ENV VITE_RECOVERY_CONTACT=${VITE_RECOVERY_CONTACT} \
    VITE_SYNC_SOFT_MS=${VITE_SYNC_SOFT_MS} \
    VITE_SYNC_HARD_MS=${VITE_SYNC_HARD_MS}
RUN npm run build

FROM nginx:1.28-alpine

RUN printf '%s\n' \
    'server {' \
    '  listen 83;' \
    '  server_name _;' \
    '  server_tokens off;' \
    '  root /usr/share/nginx/html;' \
    '  index index.html;' \
    '  location /assets/ {' \
    '    try_files $uri =404;' \
    '    expires 1y;' \
    '    add_header Cache-Control "public, immutable";' \
    '  }' \
    '  location = /index.html {' \
    '    add_header Cache-Control "no-cache";' \
    '  }' \
    '  location = /peer-media-sw.js {' \
    '    add_header Cache-Control "no-cache";' \
    '  }' \
    '  location / {' \
    '    try_files $uri $uri/ /index.html;' \
    '  }' \
    '}' > /etc/nginx/conf.d/default.conf

COPY --from=builder /src/dist /usr/share/nginx/html

EXPOSE 83
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:83/ >/dev/null || exit 1

CMD ["nginx", "-g", "daemon off;"]
