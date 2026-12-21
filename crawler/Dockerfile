FROM rust:1-slim AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release --locked

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 crawler
COPY --from=build /src/target/release/job-crawler /usr/local/bin/job-crawler
USER crawler
ENV CRAWLER_ADDR=0.0.0.0:8081
EXPOSE 8081
CMD ["job-crawler"]
