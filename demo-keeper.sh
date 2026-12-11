#!/bin/bash
# Keep only the demo server on :8099 alive. The ssh tunnel is left alone so its address does not change.
cd /downloads/spx-gym-os
while true; do
  if ! curl -fsS -m 5 http://127.0.0.1:8099/api/health 2>/dev/null | grep -q '"ok":true'; then
    sleep 2
    if ! curl -fsS -m 5 http://127.0.0.1:8099/api/health 2>/dev/null | grep -q '"ok":true'; then
      echo "$(date '+%F %T') restarting demo server" >> /tmp/demo-keeper.log
      pkill -9 -f 'DATA_DIR=/tmp/demodemo' 2>/dev/null
      DATA_DIR=/tmp/demodemo PORT=8099 SEED_TEST=1 COOKIE_SECURE=1 setsid nohup node server.js >> /tmp/spx-wd/server.log 2>&1 &
      sleep 8
    fi
  fi
  sleep 15
done
