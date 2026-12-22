# shellcheck shell=bash
# Shared by play-local and check-scheduler. Requires Bash 5.1 and Linux setsid.
set -euo pipefail
set +m
umask 077
ulimit -c 0

die() { printf 'Hearthstead — %s\n' "$*" >&2; exit 1; }
(( BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 1) )) ||
    die 'Use Bash 5.1 or newer.'

require() {
    local tool
    for tool in "$@"; do
        command -v "$tool" >/dev/null || die "Missing required command $tool"
    done
}

unset CDPATH
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
root=$PWD
export APP_BASE_PATH="$root" OTEL_SDK_DISABLED=true
export CARGO_TARGET_DIR="$root/target"
unset CARGO_BUILD_TARGET
declare -A children=()
session=

finish() {
    local pid i running
    trap - EXIT
    trap '' INT TERM HUP
    set +e
    # Each child has its own process group, including any nested schedule:run.
    for pid in "${!children[@]}"; do
        kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null
    done
    for ((i=0; i<100; i++)); do
        running=false
        for pid in "${!children[@]}"; do
            if kill -0 -- "-$pid" 2>/dev/null; then running=true; fi
        done
        "$running" || break
        sleep 0.1
    done
    for pid in "${!children[@]}"; do
        kill -KILL -- "-$pid" 2>/dev/null
        wait "$pid" 2>/dev/null
    done
    if [[ -n $session ]]; then
        [[ ! -f $session/.env ]] || unlink "$session/.env"
        [[ ! -f $session/hearthstead ]] || unlink "$session/hearthstead"
        rmdir "$session"
    fi
}

trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

start_child() {
    local name=$1
    shift
    setsid -- "$@" 9>&- </dev/null >/dev/null 2>&1 &
    children[$!]=$name
}

run_quiet() {
    local pid status=0
    start_child "$@"
    pid=$!
    wait "$pid" || status=$?
    unset 'children[$pid]'
    return "$status"
}

run_step() {
    run_quiet "$@" || die "$1 failed (exit $?)."
}

build_game() {
    require cargo setsid mktemp
    mkdir -p "$root/target"
    session=$(mktemp -d "$root/target/play.XXXXXXXX")
    game="$session/hearthstead"
    printf 'Building Hearthstead locally…\n'
    run_step 'Cargo build' cargo build --locked --manifest-path "$root/Cargo.toml" \
        --target-dir "$root/target" --bin hearthstead
    # schedule:work resolves current_exe() every minute. Keep its inode named across Cargo relinks.
    ln "$root/target/debug/hearthstead" "$game" ||
        cp --reflink=auto "$root/target/debug/hearthstead" "$game"
}

migrate_game() {
    local status=0
    run_quiet 'Database check' "$game" local:database preflight || status=$?
    case $status in
        0) ;;
        2) die 'Use a loopback PostgreSQL database and a local or testing environment.' ;;
        3) die 'Unexpected database contents. Use an empty database or the appropriate Hearthstead database.' ;;
        *) die 'PostgreSQL preflight failed. Check the local database, credentials and configuration.' ;;
    esac
    run_step 'Forward migration' "$game" migrate --no-interaction
}
