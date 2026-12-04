#!/usr/bin/env bash
# Usage: guard.sh <real ffmpeg/ffprobe binary> [args...]
# Blocks anything that could reach the network or read files outside the job folder, then runs the real binary.
real="$1"
shift
args=()
prev=""
# Filters that read a file given by path (fonts are allowed: fontfile/fontsdir point at system fonts).
file_filter_re="(^|[,;:[ =])(movie|amovie|subtitles|ass|textfile|filename)=['\"]?(/|~|\\\\|[A-Za-z]\\\\?:)"
block() {
  echo "Blocked by AI Koorpu: $1" >&2
  exit 2
}
for a in "$@"; do
  # Any URL, e.g. https://..., rtmp://..., or a movie=http://... filter.
  case "$a" in
    *://*) block "network access is not allowed in editing jobs ($a)" ;;
  esac
  # Protocol prefixes such as tcp:host, udp:host, http:host (but not C:/ drive paths or file:/pipe:).
  if [[ "$a" =~ ^[A-Za-z][A-Za-z0-9+.-]+: ]] && [[ ! "$a" =~ ^(file|pipe): ]]; then
    block "network protocols are not allowed in editing jobs ($a)"
  fi
  # Files only inside the job folder: no absolute or home paths, no parent-folder steps.
  case "$a" in
    /* | ~* | \\* | [A-Za-z]:/* | [A-Za-z]:\\*) block "only files inside the job folder can be used ($a)" ;;
    ..|../*|*/../*|*/..|..\\*|*\\..\\*) block "only files inside the job folder can be used ($a)" ;;
  esac
  if [[ "$a" =~ $file_filter_re ]]; then
    block "filters may only read files inside the job folder ($a)"
  fi
  # The concat demuxer's safe mode refuses absolute and ../ paths inside list files; keep it on.
  if [ "$prev" = "-safe" ] && [ "$a" = "0" ]; then
    block "-safe 0 is not allowed (use relative paths in the list file)"
  fi
  # Inputs may only read local files (this also covers playlists and concat lists).
  if [ "$a" = "-i" ]; then
    args+=("-protocol_whitelist" "file,pipe,fd,crypto,data")
  fi
  args+=("$a")
  prev="$a"
done
exec "$real" "${args[@]}"
