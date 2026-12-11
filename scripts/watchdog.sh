#!/bin/bash
# SPX GYM OS watchdog: keeps the server and (optionally) a localhost.run tunnel alive.
# Usage: DATA_DIR=/path PORT=8099 TUNNEL=1 bash scripts/watchdog.sh   (TUNNEL=0 on a real host)
# Writes: $WD_DIR/watchdog.log (events), $WD_DIR/url.txt (current public address), $WD_DIR/server.log
PORT=${PORT:-8099}; DATA_DIR=${DATA_DIR:-/tmp/demodata2}; TUNNEL=${TUNNEL:-1}; WD_DIR=${WD_DIR:-/tmp/spx-wd}
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; mkdir -p "$WD_DIR"; LOG="$WD_DIR/watchdog.log"
export DATA_DIR PORT SEED_TEST=${SEED_TEST:-0} COOKIE_SECURE=${COOKIE_SECURE:-1}
log(){ echo "$(date '+%F %T') $*" >> "$LOG"; tail -n 2000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; }
healthy(){ curl -fsS -m 5 "http://127.0.0.1:$PORT/api/health" 2>/dev/null | grep -q '"ok":true'; }
start_server(){ pkill -f "$ROOT/server.js" 2>/dev/null; sleep 1; (cd "$ROOT"; setsid nohup node "$ROOT/server.js" >> "$WD_DIR/server.log" 2>&1 &); for i in $(seq 1 20); do sleep 1; healthy && return 0; done; return 1; }
start_tunnel(){ pkill -f "R 80:127.0.0.1:$PORT" 2>/dev/null; sleep 1; : > "$WD_DIR/tunnel.log"; (setsid nohup ssh -o StrictHostKeyChecking=no -o ServerAliveInterval=20 -o ServerAliveCountMax=3 -R 80:127.0.0.1:$PORT nokey@localhost.run >> "$WD_DIR/tunnel.log" 2>&1 &); for i in $(seq 1 25); do sleep 1; U=$(grep -a -o 'https://[A-Za-z0-9.-]*lhr.life' "$WD_DIR/tunnel.log" | sort -u | head -1); [ -n "$U" ] && { echo "$U" > "$WD_DIR/url.txt"; log "TUNNEL NEW ADDRESS $U"; return 0; }; done; return 1; }
tunnel_ok(){ U=$(cat "$WD_DIR/url.txt" 2>/dev/null); [ -n "$U" ] && pgrep -f "R 80:127.0.0.1:$PORT" >/dev/null && curl -fsS -m 10 "$U/api/health" 2>/dev/null | grep -q '"ok":true'; }
log "watchdog start (port $PORT, tunnel $TUNNEL)"; bad=0; tbad=0
while true; do
  if healthy; then bad=0; else bad=$((bad+1)); log "health check failed ($bad/2)"; if [ $bad -ge 2 ]; then log "restarting server"; start_server && log "server back up" || log "server FAILED to start, see server.log"; bad=0; fi; fi
  if [ "$TUNNEL" = 1 ] && healthy; then
    if tunnel_ok; then tbad=0; else tbad=$((tbad+1)); log "tunnel check failed ($tbad/2)"; if [ $tbad -ge 2 ]; then log "restarting tunnel"; start_tunnel || log "tunnel FAILED to give an address"; tbad=0; fi; fi
  fi
  sleep 20
done
