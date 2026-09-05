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

## 2026-09-05 – Automatischer Chart-Vision-Pfad

### Kontext

Nutzer-Feedback nach dem ersten Test: Phase 1 (reines Fundament) entsprach nicht der Erwartung. Gewünscht war explizit automatische Erkennung wiederkehrender Formationen (Preiszonen, Candlestick-/Kursverlaufsmuster, zeitbasiert) direkt aus dem Bild, ohne manuelles Einzeichnen. Das wurde in dieser Session umgesetzt, mit denselben nicht verhandelbaren Regeln wie zuvor (keine erfundenen Scores, Evidenz speichern, `asOf` respektieren).

### Entscheidungen

- **Klarstellung zu „keine fest codierten VWAP-/POC-/Candlestick-Regeln“ (Foundation-Log, 2026-09-04):** Diese Regel bezog sich auf *statistisch gelernte/gewichtete* Formationen, nicht auf mathematisch exakt definierte Größen. Ein FVG (3-Kerzen-Lücke) oder eine VWAP-Berührung sind deterministische Formeln auf echten OHLC-Werten — keine Schätzung, kein Score. Das ist mit der ursprünglichen Regel vereinbar, solange nichts *erfunden* wird.
- **Pixelbasierte Bildverarbeitung statt Requirement für externe Vision-APIs**: Alles läuft lokal und dependency-free. Ein eigener PNG-Decoder (`png.js`, nutzt nur `node:zlib`) macht Pixelzugriff ohne neue Abhängigkeit möglich.
- **Preisachsen-OCR per selbstgebautem 5x7-Digit-Template-Matching statt externer OCR-Bibliothek** (z. B. tesseract.js): hält die „keine npm-Abhängigkeiten“-Entscheidung aufrecht. Nutzer hat sich explizit für „voll automatisch inkl. OCR“ entschieden und den Kompromiss (grobe Erkennung, sauberer Abbruch bei Unsicherheit statt Rateergebnis) akzeptiert.
- **VWAP/Volumenprofil werden aus dem Bild ausgelesen, nicht neu berechnet**: ATAS zeichnet sie bereits; die Linie wird als Pixel-Pfad nachverfolgt, die Volumenprofil-Fläche über ihre gerenderte horizontale Ausdehnung gemessen. Das vermeidet die Notwendigkeit, echte Volumendaten zu besitzen, die aus einem Screenshot ohnehin nicht rekonstruierbar wären.
- **Getrennte `detected_*`-Tabellen statt Wiederverwendung von `zones`/`patterns`**: Die bestehenden Tabellen aus der Phase-1-Architektur sind für einen anderen, manuellen Workflow mit Outcome-Tracking vorgesehen. Die neue automatische Engine bekommt eigene, klar versionierte Tabellen (Regel „jede Engine versionieren“).
- **Kein Datei-Zugriff auf echte Screenshots in dieser Session** (Chat-Bilder statt Dateianhang) → die gesamte Pipeline wurde gegen einen selbst gebauten, realistischen synthetischen Testchart entwickelt und verifiziert (`test/helpers/sample-chart.js`), inklusive eines vollständigen Browser-Durchlaufs mit Screenshot-Beweis. Echte Kalibrierung gegen ATAS-Screenshots des Nutzers steht noch aus (siehe `TODO.md` #1).
- **Manuelles Zonen-Einzeichnen aus der UI entfernt**, da der Nutzer das explizit als nicht nötig bezeichnet hat. Die Annotation-Endpunkte im Backend bleiben bestehen (nicht entfernt, nur ungenutzt), falls später wieder gebraucht.

### Verworfene Ansätze

- Externe OCR-Bibliothek für die Achsenbeschriftung: hätte die dependency-free-Entscheidung gebrochen und zusätzliches Fehlerrisiko bei ähnlichen Ziffern (6/8, 3/8) ohne Kontrollmöglichkeit eingeführt.
- Vollautomatische Kalibrierung ohne jede Rückfallebene: Bei fehlgeschlagener Kalibrierung wird bewusst nichts geraten — `chart_calibrations.price_slope` bleibt `null`, nachgelagerte Schritte werden übersprungen, statt falsche Werte zu erzeugen.
