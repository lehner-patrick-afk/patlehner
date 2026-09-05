# ES-Futures Research Tool

Ein lokales, erklärbares ES-Futures-Research-Tool, das ATAS-Screenshots schrittweise über H4 → M15 → M1 verknüpft. Kein Signalgeber — siehe [`CLAUDE.md`](./CLAUDE.md) und [`ARCHITECTURE.md`](./ARCHITECTURE.md) für die verbindlichen Regeln.

Läuft komplett lokal auf `127.0.0.1`, ohne npm-Abhängigkeiten, mit SQLite und einer Browser-UI ohne Build-Schritt.

Jeder hochgeladene PNG-Screenshot wird automatisch analysiert: Preisachse kalibrieren, Kerzen aus den Pixeln extrahieren, die im Chart bereits gezeichnete VWAP-Linie und Volumenprofil-Fläche auslesen, daraus FVGs und mechanische Level-Reaktionen erkennen — mit echter Häufigkeitszählung, ohne erfundene Scores. Details und aktuelle Grenzen (nur PNG, Kalibrierung bisher nur gegen synthetische Testcharts verifiziert) stehen in [`CLAUDE.md`](./CLAUDE.md) und [`TODO.md`](./TODO.md).

## Voraussetzung

[Node.js](https://nodejs.org/) 24 LTS oder neuer — wird für `node:sqlite` benötigt.

## Einmalige lokale Einrichtung

Diese Codebasis wurde in einer Cloud-Session erstellt und muss einmal auf den eigenen Rechner geholt werden, bevor ein Desktop-Icon funktioniert:

```powershell
git clone <REPO-URL>
cd patlehner
git checkout claude/local-desktop-tool-ppjurg   # oder main/master nach dem Merge
```

Danach je nach Betriebssystem einmalig das passende Installer-Skript ausführen. Es legt eine Verknüpfung auf dem Desktop an, die den Server startet und den Browser öffnet.

### Windows

Rechtsklick auf `scripts/windows/install-desktop-shortcut.ps1` → **Mit PowerShell ausführen** (oder in PowerShell: `powershell -ExecutionPolicy Bypass -File scripts\windows\install-desktop-shortcut.ps1`).

Legt `ES-Futures Research Tool.lnk` auf dem Desktop an. Doppelklick startet `npm start` und öffnet `http://127.0.0.1:4173` im Standardbrowser.

### macOS

```bash
bash scripts/macos/install-desktop-shortcut.sh
```

Legt `ES-Futures Research Tool.command` auf dem Desktop an. Beim ersten Doppelklick kann Gatekeeper eine Sicherheitsabfrage zeigen (Systemeinstellungen → Datenschutz & Sicherheit → trotzdem öffnen).

### Linux

```bash
bash scripts/linux/install-desktop-shortcut.sh
```

Legt einen `.desktop`-Eintrag auf dem Desktop und in `~/.local/share/applications` an. Manche Desktop-Umgebungen (z. B. GNOME) verlangen beim ersten Start einen Rechtsklick auf das Icon → „Starten erlauben“.

Alle drei Installer sind idempotent und legen bei Bedarf automatisch eine lokale `.env` aus `.env.example` an (siehe [`.env.example`](./.env.example) für die Optionen).

## Manueller Start (ohne Icon)

```powershell
npm start
```

Öffnet den Server auf `http://127.0.0.1:4173`. Mit `Strg+C` beenden.

## Tests

```powershell
npm test
```

Nutzt den eingebauten `node:test`-Runner, keine zusätzlichen Pakete.

## Wichtige Dateien

- [`ARCHITECTURE.md`](./ARCHITECTURE.md): verbindlicher Architekturvorschlag und Integritätsregeln
- [`CLAUDE.md`](./CLAUDE.md): Projektübergabe, nicht verhandelbare Regeln, aktueller Stand
- [`DEVELOPMENT.md`](./DEVELOPMENT.md): Entscheidungsprotokoll
- [`TODO.md`](./TODO.md): priorisierte Weiterarbeit
- `src/`: Server, Domänenlogik, Datenzugriff
- `public/`: Browser-UI ohne Build-System
- `scripts/`: plattformspezifische Start- und Desktop-Icon-Installer

## Daten und Datenschutz

Bilder, die SQLite-Datenbank und `.env` sind git-ignoriert und verlassen den eigenen Rechner nicht. Der Server bindet ausschließlich an `127.0.0.1`.
