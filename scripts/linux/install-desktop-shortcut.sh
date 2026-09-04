#!/bin/bash
# Erstellt ein Desktop-Icon fuer das ES-Futures Research Tool.
# Einmalig ausfuehren nach dem Klonen/Pullen: bash scripts/linux/install-desktop-shortcut.sh
set -e

PROJECT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
START_SCRIPT="$PROJECT_DIR/scripts/linux/start.sh"
chmod +x "$START_SCRIPT"

TERMINAL_CMD="x-terminal-emulator"
if ! command -v x-terminal-emulator >/dev/null 2>&1; then
  for candidate in gnome-terminal konsole xfce4-terminal xterm; do
    if command -v "$candidate" >/dev/null 2>&1; then
      TERMINAL_CMD="$candidate"
      break
    fi
  done
fi

DESKTOP_ENTRY="[Desktop Entry]
Type=Application
Name=ES-Futures Research Tool
Comment=Lokales ES-Futures-Research-Tool starten (http://127.0.0.1:4173)
Exec=$TERMINAL_CMD -e \"$START_SCRIPT\"
Terminal=false
Categories=Office;Finance;
"

DESKTOP_DIR="${XDG_DESKTOP_DIR:-$HOME/Desktop}"
mkdir -p "$DESKTOP_DIR" "$HOME/.local/share/applications"

DESKTOP_FILE="$DESKTOP_DIR/es-futures-research-tool.desktop"
printf '%s' "$DESKTOP_ENTRY" > "$DESKTOP_FILE"
chmod +x "$DESKTOP_FILE"
cp "$DESKTOP_FILE" "$HOME/.local/share/applications/es-futures-research-tool.desktop"

echo "Desktop-Verknuepfung erstellt: $DESKTOP_FILE"
echo "Terminal-Emulator: $TERMINAL_CMD"
echo "Hinweis: manche Desktop-Umgebungen (z. B. GNOME) verlangen beim ersten Start"
echo "einen Rechtsklick auf das Icon -> 'Starten erlauben' / 'Trust and Launch'."
