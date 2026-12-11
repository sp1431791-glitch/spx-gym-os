#!/bin/bash
cd /downloads/spx-gym-os
pkill -9 -f 'node server.js'
pkill -9 -f 'R 80:127.0.0.1:8099'
sleep 1
DATA_DIR=/tmp/demodemo PORT=8099 SEED_TEST=1 COOKIE_SECURE=1 setsid nohup node server.js > /tmp/spx-wd/server.log 2>&1 &
for i in $(seq 1 30); do sleep 1; if curl -fsS -m 2 http://127.0.0.1:8099/api/health | grep -q ok; then echo "server up ${i}s"; break; fi; done
: > /tmp/tun3.log
setsid nohup ssh -o StrictHostKeyChecking=no -o ServerAliveInterval=20 -o ServerAliveCountMax=3 -R 80:127.0.0.1:8099 nokey@localhost.run > /tmp/tun3.log 2>&1 &
for i in $(seq 1 25); do sleep 2; U=$(grep -a -o 'https://[A-Za-z0-9.-]*lhr.life' /tmp/tun3.log | sort -u | head -1); if [ -n "$U" ]; then echo "$U" > /tmp/spx-wd/url.txt; echo "URL $U"; break; fi; done
U=$(cat /tmp/spx-wd/url.txt)
echo "health via tunnel: $(curl -s -m 20 -o /dev/null -w '%{http_code} %{time_total}s' $U/api/health)"
echo "owner page gzip: $(curl -s -m 30 -H 'accept-encoding: gzip' -o /dev/null -w '%{http_code} %{size_download}B %{time_total}s' $U/owner/)"
