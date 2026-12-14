#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
RUN_DIR="$SCRIPT_DIR/.run"
PID_FILE="$RUN_DIR/clankersrealm.pid"
LOG_FILE="$RUN_DIR/launcher.log"
PORT="${CLANKERSREALM_PORT:-5173}"
HOST="${CLANKERSREALM_HOST:-127.0.0.1}"

mkdir -p "$RUN_DIR"
cd "$SCRIPT_DIR"

# GUI file managers (Nemo/Cinnamon, .desktop launchers) run non-interactive shells
# that do not source ~/.bashrc. Ensure user-local Node/pnpm bin dirs are on PATH.
for candidate_dir in \
  "$HOME/.npm-global/bin" \
  "$HOME/.local/share/pnpm" \
  "$HOME/.local/bin" \
  "$HOME/.volta/bin" \
  "$HOME/.fnm" \
  "/usr/local/bin"; do
  if [[ -d "$candidate_dir" && ":$PATH:" != *":$candidate_dir:"* ]]; then
    PATH="$candidate_dir:$PATH"
  fi
done
export PATH

notify_error() {
  local msg="$1"
  printf 'Error: %s\n' "$msg" >&2
  printf '[%s] ERROR: %s\n' "$(date -u +"%Y-%m-%dT%H:%M:%SZ")" "$msg" >> "$LOG_FILE"
  if [[ ! -t 1 ]] && command -v notify-send >/dev/null 2>&1; then
    notify-send -u critical "ClankersRealm" "$msg" >/dev/null 2>&1 || true
  fi
}

usage() {
  cat <<EOF
ClankersRealm Launcher

Usage:
  ./clankersrealm.sh [command] [options]

Commands:
  dev        Start Vite dev server on http://${HOST}:${PORT} (default)
  preview    Build production bundle and serve local preview
  build      Run typecheck, unit tests, and production build
  test       Run typecheck and unit tests
  install    Install/refresh dependencies with pnpm
  stop       Stop any running ClankersRealm dev/preview process
  -h, --help Show this help message

Options (for dev/preview):
  --no-open  Do not automatically open the browser
  --lan      Bind to 0.0.0.0 so devices on your local network can connect

Environment:
  CLANKERSREALM_PORT  Port to bind (default: 5173)
  CLANKERSREALM_HOST  Host to bind (default: 127.0.0.1)
EOF
}

if ! command -v pnpm >/dev/null 2>&1; then
  notify_error "pnpm was not found on PATH ($PATH). Install pnpm or add its bin directory to PATH."
  exit 1
fi

terminate_pid() {
  local pid="$1"
  local label="$2"
  if ! kill -0 "$pid" >/dev/null 2>&1; then
    return
  fi
  echo "Stopping existing ${label} process (PID ${pid})..."
  kill "$pid" >/dev/null 2>&1 || true
  for _ in $(seq 1 20); do
    if ! kill -0 "$pid" >/dev/null 2>&1; then
      return
    fi
    sleep 0.2
  done
  kill -9 "$pid" >/dev/null 2>&1 || true
}

kill_tracked_instance() {
  if [[ ! -f "$PID_FILE" ]]; then
    return
  fi
  local pid
  pid="$(cat "$PID_FILE" 2>/dev/null || true)"
  rm -f "$PID_FILE"
  if [[ -n "$pid" && "$pid" != "$$" ]]; then
    terminate_pid "$pid" "ClankersRealm"
  fi
}

kill_port_listener() {
  local port="$1"
  if ! command -v lsof >/dev/null 2>&1; then
    return
  fi
  local pids
  pids="$(lsof -ti "tcp:${port}" -sTCP:LISTEN 2>/dev/null || true)"
  if [[ -z "$pids" ]]; then
    return
  fi
  for pid in $pids; do
    if [[ "$pid" != "$$" ]]; then
      terminate_pid "$pid" "port ${port} listener"
    fi
  done
}

ensure_deps() {
  if [[ ! -d node_modules || ! -x node_modules/.bin/vite ]]; then
    echo "Installing dependencies with pnpm..."
    pnpm install
  fi
}

open_browser_when_ready() {
  local url="$1"
  if ! command -v xdg-open >/dev/null 2>&1; then
    return
  fi
  (
    for _ in $(seq 1 40); do
      if curl -fsS --max-time 2 "$url" >/dev/null 2>&1; then
        nohup xdg-open "$url" >/dev/null 2>&1 </dev/null &
        exit 0
      fi
      sleep 0.25
    done
  ) &
}

CMD="dev"
OPEN_BROWSER=1
EXTRA_ARGS=()

for arg in "$@"; do
  case "$arg" in
    dev|preview|build|test|install|stop)
      CMD="$arg"
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    --no-open)
      OPEN_BROWSER=0
      ;;
    --lan)
      HOST="0.0.0.0"
      ;;
    *)
      EXTRA_ARGS+=("$arg")
      ;;
  esac
done

# When launched from a GUI file manager without a terminal, capture dev/preview output to launcher.log
if [[ ! -t 1 && ( "$CMD" == "dev" || "$CMD" == "preview" ) ]]; then
  exec >>"$LOG_FILE" 2>&1
  printf '\n[%s] Launching ClankersRealm (%s) from GUI/non-TTY\n' "$(date -u +"%Y-%m-%dT%H:%M:%SZ")" "$CMD"
fi

case "$CMD" in
  install)
    pnpm install
    exit 0
    ;;
  stop)
    kill_tracked_instance
    kill_port_listener "$PORT"
    echo "ClankersRealm stopped."
    exit 0
    ;;
  test)
    ensure_deps
    pnpm typecheck && pnpm test
    exit 0
    ;;
  build)
    ensure_deps
    pnpm typecheck && pnpm test && pnpm build
    exit 0
    ;;
  dev|preview)
    ensure_deps
    kill_tracked_instance
    kill_port_listener "$PORT"

    if [[ "$CMD" == "preview" ]]; then
      pnpm build
      LAUNCH_CMD=(pnpm exec vite preview --host "$HOST" --port "$PORT" --strictPort)
    else
      LAUNCH_CMD=(pnpm exec vite --host "$HOST" --port "$PORT" --strictPort)
    fi

    if (( ${#EXTRA_ARGS[@]} > 0 )); then
      LAUNCH_CMD+=("${EXTRA_ARGS[@]}")
    fi

    DISPLAY_HOST="$HOST"
    if [[ "$DISPLAY_HOST" == "0.0.0.0" ]]; then
      DISPLAY_HOST="localhost"
    fi
    URL="http://${DISPLAY_HOST}:${PORT}"

    echo "Starting ClankersRealm (${CMD}) at ${URL} ..."
    if (( OPEN_BROWSER == 1 )); then
      open_browser_when_ready "$URL"
    fi

    "${LAUNCH_CMD[@]}" &
    server_pid=$!
    echo "$server_pid" > "$PID_FILE"

    cleanup() {
      local status=$?
      trap - EXIT INT TERM
      if kill -0 "$server_pid" >/dev/null 2>&1; then
        kill "$server_pid" >/dev/null 2>&1 || true
      fi
      if [[ -f "$PID_FILE" && "$(cat "$PID_FILE" 2>/dev/null || true)" == "$server_pid" ]]; then
        rm -f "$PID_FILE"
      fi
      exit "$status"
    }
    trap cleanup EXIT INT TERM

    wait "$server_pid"
    ;;
esac
