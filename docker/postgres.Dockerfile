FROM docker.io/library/postgres:17-alpine@sha256:e4cb93687b062cd25a0e8f672d85a7708235009d70d31f8a7698d9370092a9c4
COPY --chmod=644 docker/create-game.sql /docker-entrypoint-initdb.d/
