# AI Koorpu production image: Node 22 + ffmpeg/ffprobe + whisper.cpp (speech-to-text) + fonts + the Claude Code CLI
# (npm dependency @anthropic-ai/claude-code, which runs every agent). Persistent data lives on a volume at /data.
# The agents use ANTHROPIC_API_KEY from the host's secrets (required in production; never baked into the image).
# Needs about 2 GB RAM and 10 GB disk. See docs/DEPLOY.md.

# --- whisper.cpp speech-to-text (Linux ffmpeg builds don't include the whisper filter) ---
FROM debian:bookworm-slim AS whisper
RUN apt-get update && apt-get install -y --no-install-recommends build-essential cmake git ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*
ARG WHISPER_VERSION=v1.7.6
RUN git clone --depth 1 --branch ${WHISPER_VERSION} https://github.com/ggml-org/whisper.cpp /src
WORKDIR /src
RUN cmake -B build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF \
      -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF \
  && cmake --build build -j"$(nproc)" --target whisper-cli
# Speech model (~148 MB). Retries because large downloads occasionally drop.
RUN curl -fSL --http1.1 --retry 5 --retry-all-errors --retry-delay 5 -o /ggml-base.bin \
      https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin \
  && test "$(stat -c %s /ggml-base.bin)" -gt 100000000

# --- app build (frontend + production node_modules) ---
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx vite build && npm prune --omit=dev && test -x node_modules/.bin/claude

# --- runtime ---
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=8080 \
    HOST=0.0.0.0
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl xz-utils bash \
      fonts-liberation fonts-dejavu-core fontconfig \
  && rm -rf /var/lib/apt/lists/* \
  && curl -fsSL https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-gpl.tar.xz \
     | tar -xJ -C /opt \
  && mv /opt/ffmpeg-master-* /opt/ffmpeg \
  && ln -s /opt/ffmpeg/bin/ffmpeg /usr/local/bin/ffmpeg \
  && ln -s /opt/ffmpeg/bin/ffprobe /usr/local/bin/ffprobe \
  && useradd -m -u 10001 koorpu
COPY --from=whisper /src/build/bin/whisper-cli /usr/local/bin/whisper-cli
COPY --from=whisper /ggml-base.bin /app/models/ggml-base.bin
WORKDIR /app
COPY --from=build /app /app
RUN chmod +x server/bin/* scripts/docker-entrypoint.sh \
  && ffmpeg -hide_banner -version | head -1 \
  && test -x /usr/local/bin/whisper-cli \
  && ldd /usr/local/bin/whisper-cli | grep -q "not found" && exit 1 || true
EXPOSE 8080
# Health check for Docker and hosts that read it; the platforms also call /health themselves.
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 CMD curl -fsS http://127.0.0.1:${PORT:-8080}/health || exit 1
ENTRYPOINT ["/app/scripts/docker-entrypoint.sh"]
