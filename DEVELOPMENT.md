# Development Log

## 2026-09-04 – Foundation v0.1

### Entscheidungen

- Node.js 24 gewählt, weil die Zielmaschine damit einen einzelnen, plattformneutralen Prozess und eingebautes SQLite erhält. Python war in der aktuellen Entwicklungsumgebung nicht installiert.
- Keine externen npm-Abhängigkeiten gewählt. Das minimiert Supply-Chain-, Installations- und Übergaberisiken in Phase 1.
- SQLite statt eines Server-DBMS: lokale Transaktionen und relationale Constraints reichen für Tausende Screenshots; das Repository kapselt eine spätere Migration.
- Kein ORM: Das Datenmodell soll für Forschungsaudits sichtbar bleiben. SQL ist derzeit klein und explizit.
- JSON/Data-URL-Upload statt Multipart: dadurch bleibt die Foundation dependency-free. Der Speicher-Overhead ist bekannt und dokumentiert.
- SVG statt gerasterter Annotation: originalgetreue Bilddaten plus überprüfbare Vektor-Overlays. Normalisierte Koordinaten lösen Anzeigegröße von gespeicherter Geometrie.
- SHA-256 verhindert exakte Screenshot-Duplikate. Wahrnehmungsbasierte und Event-Deduplizierung werden erst zusammen mit Chartkalibrierung belastbar.
- Look-ahead-Schutz ist im Schema und Read-Path repräsentiert, nicht nur dokumentiert. Pattern Occurrences erzwingen `outcome_start > observed_until`; Replay filtert auf Verfügbarkeit.

### Verworfene Ansätze

- Kein eigenes Deep-Learning-Modell: Die anfängliche Datenmenge ist zu klein.
- Keine fest codierten VWAP-/POC-/Candlestick-Regeln: sichtbare Merkmale werden später neutral extrahiert und statistisch bewertet.
- Keine erfundenen Pattern-, Confidence- oder Similarity-Werte in einer Demo-Oberfläche.
- Kein Microservice-Setup: lokale Entwicklung und Datenkonsistenz profitieren zunächst von einem modularen Monolithen.

### Einschränkungen

Siehe `CLAUDE.md` und `TODO.md`. Der aktuelle Scope ist ein echtes, persistentes Fundament, aber noch kein Bildanalyseprodukt.

## 2026-09-04 – Desktop-Setup

### Entscheidungen

- Die Implementierung entstand in einer Cloud-Session ohne Zugriff auf den physischen Rechner des Nutzers. Ein Desktop-Icon kann daher nicht direkt gesetzt werden; stattdessen liegen plattformspezifische Installer-Skripte unter `scripts/`, die der Nutzer nach `git clone`/`git pull` einmalig lokal ausführt.
- Start- und Installer-Skripte prüfen die Node-Version und geben eine klare Fehlermeldung statt eines Stacktraces, wenn `node:sqlite` fehlt.
