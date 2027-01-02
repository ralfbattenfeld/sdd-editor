#!/bin/sh
# ---------------------------------------------------------------------------
# Builds docs/user-guide.pdf from docs/user-guide.adoc.
#
# The rendering happens in the asciidoctor container image (docker or podman),
# so neither this machine nor CI needs a Ruby toolchain. The workflow
# .github/workflows/user-guide-pdf.yml runs this script whenever the guide
# changes and commits the refreshed PDF back to the repository; run it by hand
# with `npm run docs:pdf`.
# ---------------------------------------------------------------------------
set -eu
cd "$(dirname "$0")/.."

if command -v docker >/dev/null 2>&1; then
  RUNTIME=docker
elif command -v podman >/dev/null 2>&1; then
  RUNTIME=podman
else
  echo "build-user-guide-pdf: no container runtime found (need docker or podman)." >&2
  exit 1
fi

# The image name is fully qualified — podman refuses short names without a
# TTY. The :Z mount flag relabels the bind mount for SELinux (Fedora) and is
# a no-op where SELinux is not in play.
exec "$RUNTIME" run --rm -v "$PWD:/documents:Z" -w /documents \
  docker.io/asciidoctor/docker-asciidoctor \
  asciidoctor-pdf -D docs docs/user-guide.adoc
