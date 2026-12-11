#!/bin/bash
cd /downloads/spx-gym-os
pkill -9 -f 'node server.js' 2>/dev/null
rm -rf /tmp/p3data
PORT=8211 DATA_DIR=/tmp/p3data SEED_TEST=1 setsid nohup node server.js > /tmp/p3-server.log 2>&1 &
for i in $(seq 1 45); do sleep 1; if curl -s -m 2 http://127.0.0.1:8211/api/health | grep -q ok; then echo "server up in ${i}s"; break; fi; done
node p3all.mjs > /tmp/p3all-stdout.log 2>&1
echo "node exit=$?"
cat /tmp/p3all.log
