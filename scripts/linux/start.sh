#!/bin/bash
set -e
cd "$(dirname "$0")/../.."

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js wurde nicht gefunden. Bitte Node.js 24 LTS oder neuer installieren:"
  echo "https://nodejs.org/"
  read -r -p "Enter zum Beenden..." _
  exit 1
fi

if [ ! -f .env ]; then
  cp .env.example .env
fi

if command -v xdg-open >/dev/null 2>&1; then
  (sleep 2 && xdg-open "http://127.0.0.1:4173" >/dev/null 2>&1) &
fi

npm start
read -r -p "Server beendet. Enter zum Schliessen..." _
