# syntax=docker/dockerfile:1
FROM rust:1-slim-trixie AS build
WORKDIR /app
# Build dependencies first, so editing the source does not recompile them
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo 'fn main() {}' > src/main.rs && cargo build --release --locked && rm -rf src
COPY migrations ./migrations
COPY src ./src
RUN touch src/main.rs && cargo build --release --locked

FROM debian:trixie-slim
RUN useradd --system --uid 10001 --home-dir /app gtc && mkdir -p /data/media && chown -R gtc:gtc /data
WORKDIR /app
COPY --from=build /app/target/release/gtc-api /usr/local/bin/gtc-api
COPY seed ./seed
ENV BIND=0.0.0.0:8080 MEDIA_DIR=/data/media SEED_DIR=/app/seed
USER gtc
EXPOSE 8080
CMD ["gtc-api"]
