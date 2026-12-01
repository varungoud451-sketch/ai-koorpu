#!/usr/bin/env bash
# Usage: guard.sh <real ffmpeg/ffprobe binary> [args...]
# Blocks anything that could reach the network, then runs the real binary.
real="$1"
shift
args=()
for a in "$@"; do
  # Any URL, e.g. https://..., rtmp://..., or a movie=http://... filter.
  case "$a" in
    *://*)
      echo "Blocked by AI Koorpu: network access is not allowed in editing jobs ($a)" >&2
      exit 2
      ;;
  esac
  # Protocol prefixes such as tcp:host, udp:host, http:host (but not C:/ drive paths or file:/pipe:).
  if [[ "$a" =~ ^[A-Za-z][A-Za-z0-9+.-]+: ]] && [[ ! "$a" =~ ^(file|pipe): ]]; then
    echo "Blocked by AI Koorpu: network protocols are not allowed in editing jobs ($a)" >&2
    exit 2
  fi
  # Inputs may only read local files (this also covers playlists and concat lists).
  if [ "$a" = "-i" ]; then
    args+=("-protocol_whitelist" "file,pipe,fd,crypto,data")
  fi
  args+=("$a")
done
exec "$real" "${args[@]}"
