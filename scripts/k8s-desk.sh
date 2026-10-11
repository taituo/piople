#!/usr/bin/env bash
# Deploy (or update) the long-running markets Desk on the local k3s: build the image, import it into the node's
# containerd, store the two keys and the watchlist, apply deploy/k8s/desk.yaml. Needs podman, kubectl and
# passwordless `sudo k3s ctr`. Keys are read from files and never printed:
#   GATEWAY_KEY_FILE (the model gateway's bearer), OPENROUTER_KEY_FILE (Jev), WATCHLIST (default ~/chances/_work/putki/watchlist.json)
set -euo pipefail
cd "$(dirname "$0")/.."
NS=piople-desk
IMAGE="localhost/piople:desk-$(git rev-parse --short HEAD)$(git diff --quiet && git diff --cached --quiet || echo -dirty)-$(date +%s)"
: "${GATEWAY_KEY_FILE:?set GATEWAY_KEY_FILE}" "${OPENROUTER_KEY_FILE:?set OPENROUTER_KEY_FILE}"
WATCHLIST="${WATCHLIST:-$HOME/chances/_work/putki/watchlist.json}"
podman build -q -t "$IMAGE" -f deploy/Containerfile . >/dev/null
podman save "$IMAGE" | sudo -n k3s ctr images import - >/dev/null
sed "s#image: IMAGE#image: $IMAGE#" deploy/k8s/desk.yaml > /dev/null # validate the substitution target exists
kubectl apply -f <(sed -n '1,/^---/p' deploy/k8s/desk.yaml | sed '$d') >/dev/null   # the namespace first
kubectl -n $NS create secret generic desk-keys --from-file=gateway="$GATEWAY_KEY_FILE" --from-file=openrouter="$OPENROUTER_KEY_FILE" --dry-run=client -o yaml | kubectl apply -f - >/dev/null
kubectl -n $NS create configmap desk-watchlist --from-file=watchlist.json="$WATCHLIST" --dry-run=client -o yaml | kubectl apply -f - >/dev/null
sed "s#image: IMAGE#image: $IMAGE#" deploy/k8s/desk.yaml | kubectl apply -f -
kubectl -n $NS rollout status deploy/desk --timeout=180s
echo "deployed $IMAGE; talk with: scripts/pio-desk say \"...\"; follow: scripts/pio-desk log"
