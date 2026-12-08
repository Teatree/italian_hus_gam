#!/usr/bin/env bash
# Installs Casa Bot on the AI server as two systemd user services:
#   casa-bot.timer      runs the daily post at 10:05 Kyiv time (it git-pulls first)
#   casa-bot-catchup.timer  runs it again at 12:05 and 15:05 if the morning run could not post
#   casa-bot-dashboard  the stats page on port 8790, always on
# Run it from the repo checkout: bash bot/install.sh
# Undo: systemctl --user disable --now casa-bot.timer casa-bot-catchup.timer casa-bot-dashboard
set -euo pipefail
BOT="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$BOT/.." && pwd)"
NODE="$(command -v node)"
GIT="$(command -v git)"
UNITS="$HOME/.config/systemd/user"
mkdir -p "$UNITS"

if [ ! -f "$BOT/.env" ]; then
  echo "bot/.env is missing: copy bot/.env.example to bot/.env and fill in BSKY_HANDLE and BSKY_APP_PASSWORD first."
  exit 1
fi
(cd "$BOT" && npm install --omit=dev --no-audit --no-fund)

cat > "$UNITS/casa-bot.service" <<UNIT
[Unit]
Description=Casa Bot: post today's Guess My Casa result to Bluesky
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
WorkingDirectory=$REPO
# The bot pulls itself (post --pull), so a failed pull is reported on Telegram too.
ExecStart=$NODE $BOT/casa-bot.mjs post --pull
UNIT

cat > "$UNITS/casa-bot.timer" <<UNIT
[Unit]
Description=Casa Bot: every day just after the 10:00 Kyiv reset

[Timer]
OnCalendar=*-*-* 10:05:00 Europe/Kyiv
Persistent=true
RandomizedDelaySec=120

[Install]
WantedBy=timers.target
UNIT

# Catch-up: runs the same service again later in the day. The bot carries on only when the
# morning run could not finish (site unreachable, house not pushed yet); otherwise it stays quiet.
cat > "$UNITS/casa-bot-catchup.timer" <<UNIT
[Unit]
Description=Casa Bot: catch-up runs in case the morning run could not post

[Timer]
OnCalendar=*-*-* 12:05:00 Europe/Kyiv
OnCalendar=*-*-* 15:05:00 Europe/Kyiv
Unit=casa-bot.service

[Install]
WantedBy=timers.target
UNIT

cat > "$UNITS/casa-bot-dashboard.service" <<UNIT
[Unit]
Description=Casa Bot stats page
After=network-online.target

[Service]
WorkingDirectory=$REPO
ExecStart=$NODE $BOT/casa-bot.mjs dashboard
Restart=always
RestartSec=10

[Install]
WantedBy=default.target
UNIT

systemctl --user daemon-reload
systemctl --user enable --now casa-bot.timer casa-bot-catchup.timer casa-bot-dashboard.service
echo
echo "Installed. Next post:"
systemctl --user list-timers "casa-bot*" --no-pager | head -4
IP="$(hostname -I | awk '{print $1}')"
echo
echo "Stats page: http://$IP:8790/"
echo "Logs:       journalctl --user -u casa-bot -n 50"
