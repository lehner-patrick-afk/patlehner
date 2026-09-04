# Architektur

## Zielbild

Die Anwendung ist ein lokal ausführbares, screenshot-first Research-System für ES-Futures. H4, M15 und M1 teilen Infrastruktur und Evidenzspeicher, bleiben jedoch fachlich getrennte Module. Die aktuelle Version implementiert bewusst nur das belastbare Fundament. Zone Detection, Pattern Discovery, Embeddings, Similarity und statistische Szenarien sind noch nicht implementiert und werden in der UI nicht simuliert.

## Technologieentscheidung

- **Node.js 24 LTS-or-newer**: ein Runtime-Prozess, plattformneutral, gut mit Codex und Claude Code wartbar.
- **`node:http`**: keine unnötige Webframework-Abhängigkeit in Phase 1.
- **`node:sqlite` / SQLite**: robuste lokale Transaktionen, Constraints und spätere Migration via versionierter Schema-Tabelle.
- **Browser-UI ohne Build-Schritt**: HTML, CSS und ES Modules reduzieren Setup- und Übergaberisiko.
- **SVG-Annotation**: verlustfreie, nachvollziehbare Overlay-Kopie; Koordinaten werden normalisiert gespeichert.
- **`node:test`**: integrierter, schneller Test-Runner ohne zusätzliche Pakete.

## Komponenten

```text
Browser UI
  ├─ H4 / M15 / M1 Auswahl
  ├─ Upload + zeitliche Metadaten
  └─ Annotation Canvas
          │ JSON API
HTTP Application (`src/app.js`)
  ├─ Validierung und Look-ahead-Grenzen
  ├─ Bildspeicher (`data/screenshots`)
  ├─ Annotation Renderer
  └─ Replay-Snapshot
          │
Repository (`src/repository.js`)
          │
SQLite (`data/research.sqlite`)
```

## Modulgrenzen

- **H4** wird später große Struktur, übergeordnete Zonen, Szenarien und Targets liefern.
- **M15** referenziert H4-Zonen und verwaltet Tages-/Wochenkontext sowie langfristige Zone Provenance.
- **M1** darf nur innerhalb einer aktiven M15-Zone Kandidaten erzeugen und übernimmt Targets aus M15.
- Provider-spezifische Vision- und LLM-Logik wird später hinter Adaptern ergänzt. Domänenstatistik darf nie aus LLM-Text entstehen.

## Look-ahead-Schutz

`screenshots.analysis_cutoff`, `market_contexts.observed_until`, `zones.available_from` und die Dreiteilung `pattern_occurrences.observed_until < outcome_start <= outcomes.measured_from` trennen Evidenz und späteres Outcome. Der Replay-Read-Path filtert ausschließlich auf `available_from <= as_of` bzw. `analysis_cutoff <= as_of`. Künftige Analyse-Engines müssen einen expliziten `asOf`-Wert erhalten; unbeschränkte Repository-Abfragen gehören nicht in Replay-Code.

## Deduplizierung

1. Exakte Screenshot-Duplikate werden über SHA-256 und einen Unique Constraint verhindert.
2. Ein Marktereignis wird später über Instrument, Timeframe, normalisiertes Zeitfenster und Preisbereich identifiziert; `pattern_occurrences` verhindert Mehrfachzählung pro Pattern/Screenshot/Cutoff.
3. Überlappende Zonen werden nicht gelöscht, sondern über `merged_into_zone_id` auf eine kanonische Zone zusammengeführt. Provenance bleibt erhalten.

## Datenmodell

- Zeit: `trading_weeks`, `trading_days`, `screenshots`
- Beobachtung: `market_contexts`, `annotations`
- Zone: `zones`, `zone_tests`
- Lernen: `patterns`, `pattern_occurrences`, `outcomes`
- Szenario: `scenarios`, `targets`
- Entry: `entry_candidates`, `invalidations`

Alle fachlichen Entitäten besitzen stabile, typisierte UUID-basierte IDs. JSON-Spalten sind für versionierte, sich entwickelnde Feature-Vektoren vorgesehen; Kernbeziehungen und Zeitgrenzen bleiben relational.

## Geplanter Analysepfad

1. Chartkalibrierung (Plot-Bereich, Preis-/Zeitachsen) mit nachvollziehbarer Nutzerkorrektur.
2. Provider-unabhängige Candle-/Overlay-Segmentierung und strukturierte Feature Extraction.
3. Deterministische Event- und Zone-Deduplizierung.
4. Embedding-Index plus messbare Distanzfunktion.
5. Clustering mit stabilen Versionsständen und sichtbaren Beispielen/Negativfällen.
6. Walk-forward Evaluation; keine zufällige Train/Test-Mischung über Zeit.

## Sicherheit und Datenschutz

Der Server bindet standardmäßig nur an `127.0.0.1`. Bilder, SQLite-Dateien und `.env` sind git-ignoriert. Dateinamen werden bereinigt, Dateityp und Größe geprüft und gespeicherte Dateien über Content-Hashes benannt. API-Schlüssel gehören ausschließlich in `.env`.
