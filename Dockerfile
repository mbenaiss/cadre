# The files are the same on every processor: they are prepared once, and the last stage only copies.
FROM --platform=$BUILDPLATFORM oven/bun:1.4.2-alpine AS build
WORKDIR /app/dashboard
COPY dashboard/package.json dashboard/bun.lock ./
RUN bun install --frozen-lockfile
COPY dashboard/ ./
RUN bun run build
WORKDIR /app
COPY server/ server/
COPY icloud/ icloud/
# No tests, nor the fonts that only browsers without woff2 would load.
RUN rm -rf server/test icloud/test \
  && find server icloud -name '*.test.ts' -delete \
  && find dashboard/dist -name '*.woff' -delete

FROM oven/bun:1.4.2-alpine
LABEL org.opencontainers.image.source=https://github.com/mbenaiss/wallframe
WORKDIR /app/server
COPY --from=build /app/dashboard/dist /app/dashboard/dist
COPY --from=build /app/icloud /app/icloud
COPY --from=build /app/server /app/server
COPY LICENSE THIRD_PARTY.md /app/
COPY android/LICENSE-photo-frame-dashboard.txt /app/android/
ARG VERSION=
# The base image has a version of its own.
LABEL org.opencontainers.image.version=$VERSION
ENV NODE_ENV=production DATA_DIR=/data WALLFRAME_VERSION=$VERSION
EXPOSE 8787
CMD ["bun", "--smol", "run", "src/index.ts"]
