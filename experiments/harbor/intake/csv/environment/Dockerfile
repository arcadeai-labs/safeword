FROM node:22.23.5-bookworm@sha256:7c400d78797d8cbe3f6bb21d2227b86af4cd24b0014cc9f62ff989cc16de988e
ARG CLAUDE_VERSION
ARG CODEX_VERSION
ARG AGY_VERSION
ARG AGY_AMD64_URL
ARG AGY_AMD64_SHA512
ARG AGY_ARM64_URL
ARG AGY_ARM64_SHA512
ARG GROK_VERSION
ARG GROK_AMD64_URL
ARG GROK_AMD64_SHA256
ARG GROK_ARM64_URL
ARG GROK_ARM64_SHA256
RUN npm install --global --no-audit --no-fund bun@1.4.4 \
    "@anthropic-ai/claude-code@${CLAUDE_VERSION}" "@openai/codex@${CODEX_VERSION}" \
    && if [ -n "${AGY_VERSION:-}" ]; then \
         apt-get update && apt-get install -y --no-install-recommends dbus gnome-keyring \
         && rm -rf /var/lib/apt/lists/* \
         && case "$(uname -m)" in \
              x86_64|amd64) agy_url="${AGY_AMD64_URL:-}"; agy_sha="${AGY_AMD64_SHA512:-}" ;; \
              aarch64|arm64) agy_url="${AGY_ARM64_URL:-}"; agy_sha="${AGY_ARM64_SHA512:-}" ;; \
              *) echo "Unsupported Linux architecture: $(uname -m)" >&2; exit 1 ;; \
            esac \
         && if [ -z "$agy_url" ] || [ -z "$agy_sha" ]; then \
              echo "Missing pinned Antigravity Linux artifact URL/SHA512 for $(uname -m)" >&2; exit 1; \
            fi \
         && tmp_dir="$(mktemp -d)" \
         && curl -fsSL "$agy_url" -o "$tmp_dir/agy.pkg" \
         && printf '%s  %s\n' "$agy_sha" "$tmp_dir/agy.pkg" | sha512sum -c - \
         && case "$agy_url" in \
              *.tar.gz*) tar -xzf "$tmp_dir/agy.pkg" -C "$tmp_dir" antigravity && install -m 755 "$tmp_dir/antigravity" /usr/local/bin/agy ;; \
              *) install -m 755 "$tmp_dir/agy.pkg" /usr/local/bin/agy ;; \
            esac \
         && rm -rf "$tmp_dir" \
         && [ "$(agy --version)" = "${AGY_VERSION}" ]; \
       fi \
    && if [ -n "${GROK_VERSION:-}" ]; then \
         case "$(uname -m)" in \
           x86_64|amd64) grok_url="${GROK_AMD64_URL:-}"; grok_sha="${GROK_AMD64_SHA256:-}" ;; \
           aarch64|arm64) grok_url="${GROK_ARM64_URL:-}"; grok_sha="${GROK_ARM64_SHA256:-}" ;; \
           *) echo "Unsupported Linux architecture: $(uname -m)" >&2; exit 1 ;; \
         esac \
         && if [ -z "$grok_url" ] || [ -z "$grok_sha" ]; then \
              echo "Missing pinned Grok Linux artifact URL/SHA256 for $(uname -m)" >&2; exit 1; \
            fi \
         && curl -fsSL "$grok_url" -o /tmp/grok \
         && printf '%s  %s\n' "$grok_sha" /tmp/grok | sha256sum -c - \
         && install -m 755 /tmp/grok /usr/local/bin/grok \
         && rm -f /tmp/grok \
         && [ "$(grok --version | awk '{print $2}')" = "${GROK_VERSION}" ]; \
       fi
WORKDIR /app
COPY package.json .gitignore ./
RUN npm install --no-save --no-package-lock --no-audit --no-fund \
    @cucumber/cucumber@13.3.0 eslint@10.4.0 jiti@2.6.1 tsx@4.23.15 \
    prettier@3.10.1 publint@0.3.25 knip@6.46.1 dependency-cruiser@18.8.0 @types/node@26.6.6 \
    && git init -q -b main && git add package.json .gitignore \
    && GIT_AUTHOR_DATE=2026-11-24T00:00:00Z GIT_COMMITTER_DATE=2026-11-24T00:00:00Z \
       git -c user.name=Harbor -c user.email=fixture@example.invalid commit -qm 'Create fresh CLI project'
