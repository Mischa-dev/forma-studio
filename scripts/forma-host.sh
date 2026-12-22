#!/usr/bin/env bash
# Run as an unprivileged Linux user with Podman and a user systemd session.
set -euo pipefail
umask 077
root="$(cd "$(dirname "$0")" && pwd)"
config="$HOME/.config/forma"
storage="$HOME/.local/share/forma"
quadlet="$HOME/.config/containers/systemd"
image=docker.io/library/node:24-bookworm-slim
if [[ ! -f "$root/studio.mjs" || ! -f "$root/dist/index.html" ]]; then echo 'Run this from the unpacked download.' >&2; exit 1; fi
if [[ "$EUID" -eq 0 ]]; then echo 'Use a regular account without sudo.' >&2; exit 1; fi
mkdir -p "$config" "$storage" "$quadlet"
# Daily backups go beside the data unless another folder was chosen.
elsewhere=''
if [[ -f "$config/backups" ]]; then elsewhere="$(cat "$config/backups")"; fi
use_backups() {
  [[ -n "$elsewhere" ]] || return 0
  local tmp
  tmp="$(mktemp "$config/unit.XXXXXX")"
  while IFS= read -r line; do
   [[ "$line" == *:/backup:z || "$line" == Environment=FORMA_BACKUP=* ]] && continue
   printf '%s\n' "$line"
   if [[ "$line" == Environment=FORMA_DATA=* ]]; then
    printf 'Volume=%s:/backup:z\nEnvironment=FORMA_BACKUP=/backup\n' "$elsewhere"
   fi
  done < "$quadlet/forma.container" > "$tmp"
  mv "$tmp" "$quadlet/forma.container"
}
case "${1:-}" in
 gate)
  file="$config/server.env"
  [[ -f "$file" ]] || { echo 'Run install first.'; exit 1; }
  read -rp 'Public origin (https://music.example.org) ' origin
  [[ "$origin" =~ ^https://[a-zA-Z0-9.-]+$ ]] || { echo 'Use an HTTPS hostname without a trailing slash.'; exit 1; }
  read -rsp 'Private five-digit studio code ' code
  echo
  [[ "$code" =~ ^[0-9]{5}$ ]] || { echo 'Use exactly five digits.'; exit 1; }
  tmp="$(mktemp "$config/env.XXXXXX")"
  trap 'rm -f "$tmp"' EXIT
  sed -E '/^(FORMA_INVITE_CODE|PUBLIC_ORIGIN)=/d' "$file" > "$tmp"
  printf '\nPUBLIC_ORIGIN=%s\nFORMA_INVITE_CODE=%s\n' "$origin" "$code" >> "$tmp"
  mv "$tmp" "$file"
  systemctl --user restart forma.service
  echo 'Studio settings saved. Check /api/home for hosted and gated before routing traffic.'
  ;;
 install)
  podman pull "$image"
  if [[ ! -f "$config/server.env" ]]; then
   cat >"$config/server.env" <<'SETTINGS'
# Uncomment the lines you use. Keep this file private.
# FORMA_INVITE_CODE=
# PUBLIC_ORIGIN=https://music.example.org
# OPENAI_API_KEY=
# OPENAI_MODELS=gpt-5-mini
# ANTHROPIC_API_KEY=
# ANTHROPIC_MODELS=claude-sonnet-4-6
# FORMA_COMPAT_URL=https://example.org/v1
# FORMA_COMPAT_KEY=
# FORMA_COMPAT_MODELS=
FORMA_DAILY_LIMIT=30
# FORMA_WORKSPACE_URL=https://workspace.example.org
# FORMA_WORKSPACE_TOKEN=
# FORMA_WORKSPACE_PROJECT=FORMA
SETTINGS
  fi
  chmod 600 "$config/server.env"
  mkdir -p "$storage/app" "$storage/db"
  cp -R "$root/dist" "$root/studio.mjs" "$storage/app/"
  cat > "$quadlet/forma.container" <<UNIT
[Unit]
Description=Forma family studio
[Container]
Image=$image
ContainerName=forma
PublishPort=127.0.0.1:3000:3000
Volume=$storage/app:/app:ro,Z
Volume=$storage/db:/data:z
EnvironmentFile=$config/server.env
Environment=FORMA_DATA=/data
WorkingDir=/app
Exec=node studio.mjs
[Service]
Restart=on-failure
[Install]
WantedBy=default.target
UNIT
  use_backups
  systemctl --user daemon-reload
  systemctl --user restart forma.service
  echo "Studio listening on localhost:3000. Settings in $config/server.env"
  ;;
 account)
  [[ -n "${2:-}" ]] || { echo 'Supply an account name.'; exit 1; }
  read -rsp 'New password (10+ characters) ' pass
  echo
  read -rsp 'Repeat password ' confirm
  echo
  [[ "$pass" == "$confirm" ]] || { echo 'Passwords differ.'; exit 1; }
  printf '%s' "$pass" | podman exec -i forma node /app/studio.mjs account "$2"
  ;;
 backups)
  [[ -f "$quadlet/forma.container" ]] || { echo 'Run install first.'; exit 1; }
  [[ "${2:-}" =~ ^/[^:[:space:]%]+$ && -d "$2" && -w "$2" ]] || { echo 'Supply the full path of a folder you can write to, without spaces.'; exit 1; }
  elsewhere="$2"
  printf '%s' "$elsewhere" > "$config/backups"
  use_backups
  systemctl --user daemon-reload
  systemctl --user restart forma.service
  echo "Daily backups now go to $elsewhere. Earlier ones stay in $storage/db/backups"
  ;;
 restore)
  [[ -f "$storage/app/studio.mjs" ]] || { echo 'Run install first.'; exit 1; }
  restore=(podman run --rm -v "$storage/app:/app:ro,z" -v "$storage/db:/data:z" -e FORMA_DATA=/data)
  if [[ -n "$elsewhere" ]]; then restore+=(-v "$elsewhere:/backup:z" -e FORMA_BACKUP=/backup); fi
  restore+=("$image" node /app/studio.mjs restore)
  # Without a day this lists the ones there are.
  if [[ -z "${2:-}" ]]; then "${restore[@]}"; exit; fi
  systemctl --user stop forma.service
  # Start the studio again whether or not this works.
  trap 'systemctl --user start forma.service' EXIT
  "${restore[@]}" "$2"
  ;;
 *) echo 'Use bash forma-host.sh install, gate, account NAME, restore DAY or backups FOLDER'; exit 1;;
esac
