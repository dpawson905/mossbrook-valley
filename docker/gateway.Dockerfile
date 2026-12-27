FROM docker.io/nginxinc/nginx-unprivileged:1.31-alpine@sha256:c3bcf3d1a53a027bfa515b9fe4fbbe7bf6b791476a5af853de439ad494b145bd AS gateway
RUN rm -f /etc/nginx/conf.d/default.conf && mkdir -p /etc/nginx/templates
COPY --chmod=644 docker/gateway.conf.template /etc/nginx/templates/default.conf.template

FROM gateway AS cloudflare
COPY --chmod=644 docker/cloudflare.conf /etc/nginx/valley-proxies/cloudflare.conf

# Direct installations must not trust extra proxies by default.
FROM gateway AS direct
