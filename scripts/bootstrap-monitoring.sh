#!/usr/bin/env bash
set -euo pipefail

# Writes the token Prometheus uses to scrape GET /metrics. The value must match
# METRICS_TOKEN in the API environment. Run before starting the monitoring stack.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/infra/monitoring/prometheus/metrics-token"
TOKEN="${METRICS_TOKEN:-dev-metrics-token}"

umask 077
printf '%s' "$TOKEN" > "$OUT"
echo "Wrote $OUT (len=${#TOKEN})"
