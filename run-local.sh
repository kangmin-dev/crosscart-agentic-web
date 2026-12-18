#!/bin/sh
# Start both agent sites and print the two URLs. Needs Node.js 22 or newer.
# Usage: ./run-local.sh [path-to-serve_site.mjs]
set -e
SERVE="${1:-tools/serve_site.mjs}"
node "$SERVE" site-b --port 8081 --open-as localhost &
B=$!
node "$SERVE" site-a --port 8080 --open-as 127.0.0.1 &
A=$!
trap 'kill $A $B 2>/dev/null' INT TERM EXIT
echo "Shipping agent (site B): http://localhost:8081/"
echo "Shop (site A):           http://127.0.0.1:8080/"
wait
