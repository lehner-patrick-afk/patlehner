#!/bin/bash
# Erstellt ein Desktop-Icon fuer das ES-Futures Research Tool.
# Einmalig ausfuehren nach dem Klonen/Pullen: bash scripts/macos/install-desktop-shortcut.sh
set -e

PROJECT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
START_SCRIPT="$PROJECT_DIR/scripts/macos/start.command"
LINK_PATH="$HOME/Desktop/ES-Futures Research Tool.command"

chmod +x "$START_SCRIPT"
ln -sf "$START_SCRIPT" "$LINK_PATH"

echo "Desktop-Verknuepfung erstellt: $LINK_PATH"
echo "Doppelklick startet den lokalen Server und oeffnet den Browser."
echo "Hinweis: macOS Gatekeeper kann beim ersten Start eine Sicherheitsabfrage zeigen"
echo "(Systemeinstellungen -> Datenschutz & Sicherheit -> trotzdem oeffnen)."
