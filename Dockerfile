FROM node:22-bookworm-slim
# ffmpeg: video/GIF encoding and procedural music. chromium + fonts: HyperFrames renders HTML motion graphics in headless Chromium.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg openssl ca-certificates chromium fonts-liberation && rm -rf /var/lib/apt/lists/*

# HyperFrames CLI and a local GSAP build, outside the app's dependencies (no lockfile change, nothing fetched at render time).
RUN npm install --prefix /opt/hyperframes --no-audit --no-fund --omit=dev hyperframes@0.10.46 gsap@3.15.0 && npm cache clean --force

RUN corepack enable && corepack prepare pnpm@10.33.4 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY prisma ./prisma
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build && node scripts/patch-next-content-length.mjs

ENV NODE_ENV=production
# Creative renderer: use HyperFrames when present, fall back to ffmpeg-only rendering if it fails.
ENV HYPERFRAMES_BIN=/opt/hyperframes/node_modules/.bin/hyperframes \
    HYPERFRAMES_BROWSER_PATH=/usr/bin/chromium \
    HYPERFRAMES_CHROME_SANDBOX=0 \
    HYPERFRAMES_NO_TELEMETRY=1 \
    HYPERFRAMES_NO_UPDATE_CHECK=1 \
    HYPERFRAMES_SKIP_SKILLS=1 \
    CREATIVE_GSAP_PATH=/opt/hyperframes/node_modules/gsap/dist/gsap.min.js
EXPOSE 8080

CMD ["sh", "-c", "pnpm exec prisma migrate deploy && pnpm start"]
