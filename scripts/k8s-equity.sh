#!/usr/bin/env bash
# Deploy the Markets Lab on the local k3s: three paper-market universes (us, fi, crypto) of the equity-lab domain pack,
# each its own Deployment (one Store writer), Piople Store, ledger and price CronJob in namespace piople-equity.
# Build the image, import it into containerd, copy the gateway and Jev keys from the markets Desk's secret, apply.
#   scripts/k8s-equity.sh            deploy all   |   UNIVERSES="fi" scripts/k8s-equity.sh   only some
set -euo pipefail
cd "$(dirname "$0")/.."
NS=piople-equity
IMAGE="localhost/piople-equity:lab-$(date +%s)"
UNIVERSES="${UNIVERSES:-us fi crypto}"
CTX=$(mktemp -d); trap 'rm -rf "$CTX"' EXIT
mkdir -p "$CTX/extensions"; cp package.json package-lock.json "$CTX/"; cp -r src "$CTX/src"
cp -r extensions/equity-lab "$CTX/extensions/equity-lab"; rm -rf "$CTX/extensions/equity-lab/results"
cat > "$CTX/Containerfile" <<'DOCKER'
FROM docker.io/library/node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY extensions ./extensions
ENV NODE_ENV=production
USER 10001:10001
WORKDIR /app/extensions/equity-lab
DOCKER
podman build -q -t "$IMAGE" -f "$CTX/Containerfile" "$CTX" >/dev/null
podman save "$IMAGE" | sudo -n k3s ctr images import - >/dev/null
kubectl apply -f - >/dev/null <<YAML
apiVersion: v1
kind: Namespace
metadata: { name: $NS }
YAML
kubectl -n piople-desk get secret desk-keys -o json | python3 -c '
import json,sys
s=json.load(sys.stdin)
print(json.dumps({"apiVersion":"v1","kind":"Secret","metadata":{"name":"equity-keys","namespace":"piople-equity"},"type":"Opaque","data":{"gateway":s["data"]["gateway"],"openrouter":s["data"]["openrouter"]}}))' | kubectl apply -f - >/dev/null
kubectl apply -f deploy/k8s/equity-base.yaml >/dev/null
spec() { case $1 in us) echo "us 252 30_22_*_*_1-5";; fi) echo "fi 252 0_17_*_*_1-5";; crypto) echo "crypto 365 10_0_*_*_*";; esac; }
for u in $UNIVERSES; do
  read -r PRESET PPY CRON <<<"$(spec $u)"; CRON=${CRON//_/ }
  sed -e "s#IMAGE#$IMAGE#g" -e "s#UNIVERSE#$u#g" -e "s#PRESET#$PRESET#g" -e "s#PPY#$PPY#g" -e "s#SCHEDULE#$CRON#g" deploy/k8s/equity-universe.yaml | kubectl apply -f - >/dev/null
  kubectl -n $NS rollout status deploy/equity-$u --timeout=240s
done
kubectl -n $NS delete deploy/equity --ignore-not-found >/dev/null
echo "deployed $IMAGE ($UNIVERSES); talk: scripts/pio-equity <universe> say \"...\""
