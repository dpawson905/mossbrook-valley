FROM docker.io/library/rust:1.100-trixie@sha256:bba277538a60da8b5f6c96dd08f441b97d6db4f0e8e2209ea9a0cba02517ae26 AS rust
WORKDIR /game
COPY Cargo.toml Cargo.lock ./
# Cache the release dependencies independently from the game sources.
RUN mkdir src && touch src/lib.rs && cargo build --release --locked --lib \
    && cargo clean --release -p hearthstead && rm src/lib.rs
COPY build.rs ./
COPY database/ database/
COPY src/ src/
RUN cargo build --release --locked --offline --bin hearthstead

FROM docker.io/library/node:24-alpine3.24@sha256:d8d97e479cdc64f052f81f129362168717c59783ade8dcc1abd22e1cca8dbd7c AS browser
WORKDIR /game
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json vite.config.ts ./
COPY resources/ resources/
COPY public/ public/
RUN npm run build

FROM docker.io/library/debian:trixie-slim@sha256:7378260c0a098d27ac206225db5e7d92b8c7c84ea7afccc86eeb513756bbd392
WORKDIR /game
COPY --from=rust /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=rust /game/target/release/hearthstead /usr/local/bin/
COPY --from=browser /game/public/ public/
COPY --from=browser /game/resources/views/ resources/views/
COPY docker/health /usr/local/bin/
RUN chmod -R a+rX public resources && chmod 755 /usr/local/bin/health \
    && mkdir -p storage/framework storage/logs && chown -R 10001:10001 storage
USER 10001:10001
ENTRYPOINT ["/usr/local/bin/hearthstead"]
