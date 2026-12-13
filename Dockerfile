# Railway ehitab selle Dockerfile'i järgi: Caddy serveerib staatilist kausta site/
FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY site /srv
