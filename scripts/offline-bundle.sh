#!/usr/bin/env bash
# ARTEX Lite v2 offline Docker bundle helper.
#
# Packages the unified ARTEX Lite image (artex-lite:local) together with
# PostgreSQL (postgres:16-alpine) into a single compressed tarball + SHA-256
# checksum for air-gapped / offline deployment.
#
# Usage:
#   scripts/offline-bundle.sh save [--build] [output.tar.gz]
#   scripts/offline-bundle.sh load <bundle.tar.gz>
#   scripts/offline-bundle.sh verify
#
# Optional environment variables:
#   ARTEX_IMAGE      (default: artex-lite:local)
#   POSTGRES_IMAGE   (default: postgres:16-alpine)
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ARTEX_IMAGE="${ARTEX_IMAGE:-artex-lite:local}"
POSTGRES_IMAGE="${POSTGRES_IMAGE:-postgres:16-alpine}"
DEFAULT_OUTPUT="${ROOT_DIR}/dist/artex-lite-offline-bundle.tar.gz"

info() { printf '[offline-bundle] %s\n' "$*"; }
err()  { printf '[offline-bundle] ERROR: %s\n' "$*" >&2; }
die()  { err "$*"; exit 1; }

usage() {
  cat <<'EOF'
ARTEX Lite v2 offline Docker bundle tool

Usage:
  scripts/offline-bundle.sh save [--build] [output.tar.gz]
      Save artex-lite:local and postgres:16-alpine into a compressed bundle
      and write a matching .sha256 checksum file.
      Pass --build to build artex-lite:local via `docker compose build artex`
      first and pull postgres:16-alpine if not already cached locally.

  scripts/offline-bundle.sh load <bundle.tar.gz>
      Verify the .sha256 checksum (if present next to the bundle) and load
      the images into the local Docker daemon.

  scripts/offline-bundle.sh verify
      Verify that both required images are present in the local Docker daemon.
EOF
}

require_docker() {
  command -v docker >/dev/null 2>&1 || die "docker CLI not found in PATH"
  docker info >/dev/null 2>&1 || die "cannot reach Docker daemon (is Docker running?)"
}

sha256_file() {
  local file="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$file" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$file" | awk '{print $1}'
  else
    die "neither sha256sum nor shasum found"
  fi
}

cmd_verify() {
  require_docker
  local missing=0
  for img in "$ARTEX_IMAGE" "$POSTGRES_IMAGE"; do
    if docker image inspect "$img" >/dev/null 2>&1; then
      local arch size
      arch="$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$img")"
      size="$(docker images --format '{{.Size}}' "$img" | head -n 1)"
      info "OK: ${img} (${arch}, ${size})"
    else
      err "MISSING: ${img}"
      missing=1
    fi
  done
  [ "$missing" -eq 0 ] || die "one or more required images are missing locally"
}

cmd_save() {
  require_docker
  local do_build=0
  local output=""

  while [ "$#" -gt 0 ]; do
    case "$1" in
      --build)
        do_build=1
        shift
        ;;
      -h|--help)
        usage
        exit 0
        ;;
      -*)
        die "unknown option for save: $1"
        ;;
      *)
        [ -z "$output" ] || die "unexpected extra argument: $1"
        output="$1"
        shift
        ;;
    esac
  done

  output="${output:-$DEFAULT_OUTPUT}"

  if [ "$do_build" -eq 1 ]; then
    info "Building ${ARTEX_IMAGE} via docker compose..."
    (cd "$ROOT_DIR" && docker compose build artex)
    if ! docker image inspect "$POSTGRES_IMAGE" >/dev/null 2>&1; then
      info "Pulling ${POSTGRES_IMAGE}..."
      docker pull "$POSTGRES_IMAGE"
    fi
  fi

  cmd_verify

  local out_dir
  out_dir="$(dirname "$output")"
  mkdir -p "$out_dir"

  local tmp_out="${output}.tmp.$$"
  trap 'rm -f "$tmp_out"' EXIT

  info "Exporting images (${ARTEX_IMAGE}, ${POSTGRES_IMAGE}) to ${output}..."
  case "$output" in
    *.tar.gz|*.tgz)
      docker save "$ARTEX_IMAGE" "$POSTGRES_IMAGE" | gzip -1 > "$tmp_out"
      ;;
    *.tar)
      docker save -o "$tmp_out" "$ARTEX_IMAGE" "$POSTGRES_IMAGE"
      ;;
    *)
      die "output path must end in .tar.gz, .tgz, or .tar (got: ${output})"
      ;;
  esac

  mv "$tmp_out" "$output"
  trap - EXIT

  local digest base_name sha_file size_human
  digest="$(sha256_file "$output")"
  base_name="$(basename "$output")"
  sha_file="${output}.sha256"
  printf '%s  %s\n' "$digest" "$base_name" > "$sha_file"
  size_human="$(du -h "$output" | awk '{print $1}')"

  info "Bundle created: ${output} (${size_human})"
  info "Checksum file : ${sha_file} (${digest})"
  info ""
  info "Offline transfer steps:"
  info "  1. Copy this repository (or docker-compose.yml, .env.example, skills/, scripts/offline-bundle.sh)"
  info "     together with ${base_name} and ${base_name}.sha256 to the offline host."
  info "  2. On the offline host, run:"
  info "       scripts/offline-bundle.sh load ${base_name}"
  info "       cp .env.example .env   # set POSTGRES_PASSWORD (and optional Ollama settings)"
  info "       docker compose up -d --no-build"
}

cmd_load() {
  require_docker
  [ "$#" -ge 1 ] || die "load requires a bundle path (e.g. scripts/offline-bundle.sh load dist/artex-lite-offline-bundle.tar.gz)"
  local bundle="$1"
  [ -f "$bundle" ] || die "bundle file not found: ${bundle}"

  local sha_file="${bundle}.sha256"
  if [ -f "$sha_file" ]; then
    info "Verifying checksum from ${sha_file}..."
    local expected actual
    expected="$(awk '{print $1}' "$sha_file" | head -n 1)"
    actual="$(sha256_file "$bundle")"
    if [ -z "$expected" ] || [ "$expected" != "$actual" ]; then
      die "checksum mismatch for ${bundle}: expected=${expected} actual=${actual}"
    fi
    info "Checksum OK (${actual})"
  else
    info "No ${sha_file} found; skipping checksum verification."
  fi

  info "Loading Docker images from ${bundle}..."
  case "$bundle" in
    *.tar.gz|*.tgz)
      gunzip -c "$bundle" | docker load
      ;;
    *)
      docker load -i "$bundle"
      ;;
  esac

  cmd_verify
  info ""
  info "Ready for offline startup:"
  info "  cp .env.example .env   # set POSTGRES_PASSWORD"
  info "  docker compose up -d --no-build"
  info "  Open http://127.0.0.1:8787"
}

main() {
  [ "$#" -ge 1 ] || { usage; exit 1; }
  local cmd="$1"
  shift
  case "$cmd" in
    save)   cmd_save "$@" ;;
    load)   cmd_load "$@" ;;
    verify) cmd_verify "$@" ;;
    -h|--help|help) usage ;;
    *) die "unknown command: ${cmd} (use --help)" ;;
  esac
}

main "$@"
