# syntax=docker/dockerfile:1

FROM rust:1.89-bookworm AS builder
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY askama.toml ./
COPY config ./config
COPY src ./src
COPY migrations ./migrations
RUN cargo build --release --locked

FROM debian:bookworm-slim AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=builder /app/target/release/zylara-api /usr/local/bin/zylara-api
COPY --from=builder /app/target/release/sync-models /usr/local/bin/sync-models
COPY config ./config
COPY migrations ./migrations
RUN useradd --system --create-home --uid 10001 zylara \
    && chown -R zylara:zylara /app
ENV API_BIND_ADDR=0.0.0.0:8080
EXPOSE 8080
USER zylara
ENTRYPOINT ["zylara-api"]

FROM rust:1.89-bookworm AS dev
WORKDIR /app
RUN rustup component add rustfmt clippy 2>/dev/null || true
COPY . .
RUN cargo fetch
EXPOSE 8080
CMD ["cargo", "run", "--bin", "zylara-api"]
