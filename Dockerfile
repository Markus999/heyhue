# npm can crash (SIGILL) under QEMU, so both npm stages run on the build machine's own architecture.
FROM --platform=$BUILDPLATFORM node:22-alpine AS frontend-builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
ARG WITH_NEW_RELIC=
RUN if [ "$WITH_NEW_RELIC" = 1 ]; then npm install --no-save @newrelic/browser-agent@1; fi
COPY index.html vite.config.ts tsconfig.json tsconfig.app.json tsconfig.node.json ./
COPY public ./public
COPY src ./src
# Imported by HelpView.tsx at build time.
COPY documentation ./documentation
RUN npm run build

FROM --platform=$BUILDPLATFORM node:22-alpine AS server-deps
WORKDIR /app
COPY server/package.json server/package-lock.json ./
# node-aead-crypto ships a native binary per architecture, so npm has to be told the target's.
ARG TARGETARCH
RUN echo "cpu=$([ "$TARGETARCH" = amd64 ] && echo x64 || echo "$TARGETARCH")" > .npmrc
RUN npm ci --omit=dev --os=linux --libc=musl
ARG WITH_NEW_RELIC=
RUN if [ "$WITH_NEW_RELIC" = 1 ]; then npm install --no-save --omit=dev --os=linux --libc=musl newrelic@14; fi

FROM node:22-alpine
RUN apk add --no-cache openssl
WORKDIR /app
COPY scripts/docker-generate-cert.mjs ./scripts/docker-generate-cert.mjs
COPY server ./server
COPY --from=server-deps /app/node_modules ./server/node_modules
COPY --from=frontend-builder /app/dist ./server/public

EXPOSE 8787

CMD ["sh", "-c", "node scripts/docker-generate-cert.mjs && cd server && npm start"]
