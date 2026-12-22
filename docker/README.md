# Hosting Mossbrook Valley on one machine

Run the commands from the project root on the machine that will host the game. This setup builds local images. It uses no Git remote, external image registry for the game, or Google account. A new stack starts with an empty PostgreSQL database. The desktop launcher and the hosted game have separate settings and saves.

## First launch

Install Docker Engine with Compose v2 or later, Bash and OpenSSL. The first build downloads the pinned base images and the dependencies in both lockfiles. It compiles Rust, so allow time and memory for that first build. A smaller machine can build the images elsewhere and load them with `docker image load`.

Choose the public origin before you generate the settings. For a local trial, omit the argument to use `http://127.0.0.1:8240`. For a hosted game replace the example hostname with the actual HTTPS hostname.

Phones first show the Home Screen installation guide on HTTPS. Serve `/valley.webmanifest`, `/valley-worker.js` and the icons in `/art/` directly from that same origin. Check that the worker returns JavaScript, then launch the cabin icon to verify that the welcome screen opens without browser controls. The worker only supplies a retry screen when navigation fails. Keep the game API, invitations and account pages out of proxy caches.

```bash
scripts/prepare-docker https://game.example.com
scripts/valley-compose config --quiet
scripts/valley-compose build
scripts/valley-compose up --no-build -d --wait
scripts/valley-compose ps -a
```

The first command creates `~/.config/mossbrook/compose.env` with file mode 600. It honors `XDG_CONFIG_HOME` or an absolute `VALLEY_ENV_FILE`. It refuses to overwrite an existing file. Keep an encrypted copy with each backup. The application key protects sessions and stored authenticator data. Changing database passwords in this file alone cannot rotate credentials in an existing Postgres volume.

Only the gateway publishes a port, bound to loopback by default. Postgres, the web application, live visits, the queue worker and one scheduler run privately. The one-shot migration container should finish with exit code 0. Health checks cover PostgreSQL, the web application, Reverb and the gateway. Check the worker and scheduler with `scripts/valley-compose logs --tail=10 worker scheduler`. You should see `AdvanceHomesteads` once a minute. The hourly task prunes expired 30-minute demos.

## Proxy and HTTPS

Terminate TLS at the site's existing reverse proxy. Forward the whole hostname to the gateway over HTTP. Preserve the original host and enable WebSocket upgrades. The browser uses the page origin for gameplay and `/app/` for WebSockets. The publishing API and internal ports stay private. This is a single Reverb process for a personal game. Keep one instance, since presence and connections live in that process.

- A proxy on the host can target `127.0.0.1:8240`. Set `VALLEY_PORT` before preparing the settings to pick another port.
- For Nginx Proxy Manager in another container, set `VALLEY_PROXY_NETWORK` in the private file to the name of its existing Docker network. Use the override below for all lifecycle commands. Only the gateway joins that network. In Proxy Hosts, forward the game domain to `mossbrook-gateway` port `8080`, scheme HTTP, with Websockets Support enabled. Configure the domain's certificate and Force SSL there.

```bash
scripts/valley-compose -f docker/proxy.yaml up --no-build -d --wait
```

The gateway replaces forwarded headers. To count guest trials by visitor IP behind a TLS proxy, set `VALLEY_PROXY_IP` to that proxy's single stable source address as seen by the gateway. The TLS proxy must set or append the actual client IP to `X-Forwarded-For`. Otherwise visitors behind that proxy may share a rate limit. Keep the web server off exposed networks because it trusts its immediate gateway. Keep the HTTPS origin, host and scheme in the private file in sync. Never paste a rendered Compose configuration or the contents of that file into a ticket or chat.

### Cloudflare in front of Nginx Proxy Manager

Keep the hostname proxied, attach a valid certificate for that hostname to the proxy host, and use Full (strict) in Cloudflare. Enable WebSocket upgrades and leave caching off for the HTML, sessions, API, invitations and worker script. The game runs on the same HTTPS origin for the website and live visits.

When Nginx Proxy Manager appends its direct peer to `X-Forwarded-For`, that peer can be a Cloudflare edge. To give visitors separate demo limits, use both overrides on every Compose command for that installation.

```bash
scripts/valley-compose -f docker/proxy.yaml -f docker/cloudflare.yaml up --no-build -d --wait
```

The second override mounts `docker/cloudflare.conf` on the game gateway only. Keep it readable by the unprivileged container user. The gateway reads the address chain from the right and stops at the first untrusted address. Keep `VALLEY_PROXY_IP` set to the exact address of the upstream proxy. Compare the included ranges against [Cloudflare’s published networks](https://www.cloudflare.com/ips/) during updates. If the upstream proxy changes address or a new Cloudflare edge is missing from the list, multiple players can share a rate limit.

## First account and email

From a private terminal, once HTTPS is working, run the following command once.

```bash
scripts/valley-compose exec -T app hearthstead valley:bootstrap
```

Open the one-use registration link yourself. It grants the first operator account. A new bootstrap before registration revokes unclaimed bootstrap links. After registration this command refuses to create another operator. A restored installation with an operator needs no bootstrap. **Settings → Account → Account invitations** creates individual seven-day links. A visit code or resident invitation can only be used by someone who already has an account. The public demo remains available without signing in.

Optional authenticator setup works locally with a TOTP app. Keep the eight one-use recovery codes safe. The server does not need a Google account.

Rowan opens the market daily from 9 AM to 5 PM in `America/New_York`. Everyone on this server shares those hours. To use a different clock, set `VALLEY_MARKET_TIMEZONE` to an IANA zone such as `Europe/London` in the private settings and recreate the services with `scripts/valley-compose up --no-build -d --wait`. A misspelled zone prevents startup.

Welcome email defaults to disabled in the container stack. To enable it, set `VALLEY_MAIL=true`, `VALLEY_RESEND_KEY` and a verified `VALLEY_RESEND_EMAIL` in the private settings. Recreate the app and worker with `scripts/valley-compose up --no-build -d --wait`. A new signup will enqueue a real welcome message. The stack never copies the development `.env` into the image.

## Back up and check a restore

Keep the database, private settings and any user files in the named storage volume. The game currently keeps world state in PostgreSQL. The following commands make a database backup and check it in a separate database. An existing restore database causes `createdb` to fail. Use a fresh name for each check.

```bash
set -eu
umask 077
mkdir -p "$HOME/mossbrook-backups"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
dump="$HOME/mossbrook-backups/$stamp.dump"
scripts/valley-compose exec -T postgres pg_dump -U mossbrook -Fc \
  --no-owner --no-privileges mossbrook > "$dump"
scripts/valley-compose exec -T postgres pg_restore --list < "$dump" >/dev/null
check="restore_${stamp,,}"
scripts/valley-compose exec -T postgres createdb -U postgres -O mossbrook "$check"
scripts/valley-compose exec -T postgres pg_restore -U mossbrook -d "$check" \
  --no-owner --no-privileges --exit-on-error --single-transaction < "$dump"
scripts/valley-compose exec -T postgres psql -U mossbrook -d "$check" \
  -c 'SELECT count(*) FROM homesteads'
```

Copy the backup off the host. A restore database is another private copy of player data. Remove only the test copy when you are finished checking it.

## Updates and checks

Before updating, back up and let other players finish. Rebuild locally, stop the previous application processes to avoid writes during migrations, then start the new stack. Leave the Postgres volume in place. The gateway re-resolves the internal addresses after a restart.

```bash
scripts/valley-compose build
scripts/valley-compose stop gateway app worker scheduler reverb
scripts/valley-compose up --no-build -d --wait
scripts/valley-compose ps -a
```

After startup, `GET /api/game-release` identifies the running server build, Vite manifest, app view, web app manifest and service worker. Rebuild and restart with the matching browser files in place. Restarting identical code keeps the same version. Vite hot reload and builds without a manifest disable automatic updates.

Leave the game page and `/api/game-release` uncached at any upstream proxy. The browser can cache the fingerprinted files under `/build/assets/`. Visible browsers and installed web apps check about every 25 seconds and on resume. Players with the game open from before this feature need to refresh once. Subsequent releases download and reopen automatically after pending saves and protected forms finish.

On a development machine with the project npm dependencies and Chrome available, run `scripts/check-compose` to create an isolated project on a random loopback port. It runs desktop and touchscreen playtests, uses a private temporary invitation for multiplayer, checks a backup and removes only that disposable stack. It never needs your game credentials.
