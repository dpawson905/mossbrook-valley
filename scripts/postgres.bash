# shellcheck shell=bash
# Dedicated rootless PostgreSQL for play-local. Existing external databases skip this file's commands.
pg_image=docker.io/library/postgres:17-alpine
pg_data=/var/lib/postgresql/data

podman_local() {
    podman --remote=false "$@" 2>/dev/null
}

check_podman() {
    require podman
    [[ $(podman_local info --format '{{.Host.Security.Rootless}}') == true ]] ||
        die 'Rootless Podman is unavailable. Check your local Podman setup.'
}

require_unused() {
    local status=0
    podman_local "$1" exists "$2" >/dev/null || status=$?
    case $status in
        1) ;;
        0) die "The PostgreSQL $1 name is already in use. Restore the matching .env or choose isolated HEARTHSTEAD_DB_* settings." ;;
        *) die "Cannot check the local Podman $1." ;;
    esac
}

new_postgres() {
    : "${db_container:?}" "${db_volume:?}" "${db_port:?}" "${db_password:?}"
    check_podman
    require_unused container "$db_container"
    require_unused volume "$db_volume"
    port_free "$db_port" || die 'The PostgreSQL port is in use.'
    if ! podman_local image exists "$pg_image"; then
        run_step 'PostgreSQL image download' podman --remote=false pull "$pg_image"
    fi
    run_step 'PostgreSQL volume creation' podman --remote=false volume create "$db_volume"
    # Podman imports the password by name. Never put its value in the command line.
    POSTGRES_PASSWORD=$db_password run_step 'PostgreSQL container creation' podman --remote=false create \
        --name "$db_container" --http-proxy=false --publish "127.0.0.1:$db_port:5432" --volume "$db_volume:$pg_data" \
        --env POSTGRES_PASSWORD --env POSTGRES_USER=hearthstead --env PGUSER=hearthstead \
        --env POSTGRES_DB=hearthstead "$pg_image"
}

start_postgres() {
    local state image running volume bindings i
    check_podman
    # Restrict inspect to public metadata. Inspecting Config.Env would expose credentials.
    state=$(podman_local container inspect --format \
        '{{.ImageName}} {{.State.Running}} {{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}} {{json .HostConfig.PortBindings}}' \
        "$db_container") || die 'Missing PostgreSQL container. Restore the matching container and volume or start the configured database.'
    read -r image running volume bindings <<< "$state"
    [[ $image == "$pg_image" && $volume == "$db_volume" ]] ||
        die 'The existing container uses a different PostgreSQL image or volume.'
    podman_local volume exists "$db_volume" || die 'The saved PostgreSQL volume is missing.'
    node -e '
        const ports = JSON.parse(process.argv[1]);
        const list = ports["5432/tcp"];
        if (Object.keys(ports).length !== 1 || list?.length !== 1 ||
            (list[0].HostIp ?? list[0].HostIP) !== "127.0.0.1" ||
            String(list[0].HostPort) !== process.argv[2]) process.exit(1);
    ' "$bindings" "$db_port" 2>/dev/null || die 'The existing container has unexpected port bindings.'
    if [[ $running != true ]]; then
        port_free "$db_port" || die 'The PostgreSQL port is in use.'
        run_step 'PostgreSQL startup' podman --remote=false start "$db_container"
    fi
    for ((i=0; i<45; i++)); do
        if podman_local exec "$db_container" pg_isready -q -t 1 -h 127.0.0.1 -U hearthstead -d hearthstead; then
            return
        fi
        sleep 1
    done
    die 'PostgreSQL did not become ready. Its volume has been kept.'
}
