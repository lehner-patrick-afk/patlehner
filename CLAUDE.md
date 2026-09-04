# Claude Code Übergabe

## Projektziel

Ein lokales, erklärbares ES-Futures-Research-Tool, das ATAS-Screenshots schrittweise über H4 → M15 → M1 verknüpft und wiederkehrende Strukturen statistisch untersucht. Es ist kein Signalgeber.

## Aktueller Stand

Phase 1 ist implementiert: Web-UI, drei Module, lokaler Bildspeicher, SQLite, Zeitmetadaten, Content-Deduplizierung, Annotation Proof of Concept, Replay-Read-Path und Tests. Automatische Chartkalibrierung, Zonen und Pattern Engines fehlen absichtlich. Niemals Fake-Scores ergänzen.

## Architektur und wichtige Dateien

- `ARCHITECTURE.md`: verbindlicher Architekturvorschlag und Integritätsregeln
- `src/db/schema.js`: initiales relationales Datenmodell
- `src/app.js`: transportnahe Validierung und Endpunkte
- `src/repository.js`: Datenbankzugriffe; Replay-Queries müssen `asOf` erzwingen
- `src/domain/trading-calendar.js`: ISO-Wochen und Handelstagslogik
- `src/domain/image.js`: Upload-Decoding, Maße und Hashing
- `src/annotation-svg.js`: annotierte Bildkopie
- `public/`: UI ohne Build-System
- `TODO.md`: priorisierte Weiterarbeit
- `DEVELOPMENT.md`: Entscheidungsprotokoll

## Nicht verhandelbare Regeln

1. Keine Scores, Pattern oder Szenarien erfinden.
2. Jede Engine versionieren und ihre Rohfeatures/Evidenz speichern.
3. `asOf`/Analyse-Cutoff in jedem historischen Analysepfad erzwingen.
4. Outcome-Daten nie in Feature Extraction oder Similarity einfließen lassen.
5. Negative und neutrale Beispiele genauso erfassen wie Erfolge.
6. API-Keys, Datenbank und Chartbilder niemals committen.
7. H4, M15 und M1 fachlich getrennt halten; M1 nur mit einer referenzierten M15-Zone auswerten.

## Start und Tests

```powershell
npm test
npm start
```

Node.js 24+ ist notwendig. Es bestehen keine npm-Abhängigkeiten. Standard-URL: `http://127.0.0.1:4173`.

## Datenmodell-Kurzfassung

Screenshots gehören zu `trading_days` und `trading_weeks`. `market_contexts` enthält nur bis zum Cutoff bekannte Features. `zones` besitzen Ursprung und `available_from`; spätere Kontakte liegen in `zone_tests`. `patterns` sind versionierte Cluster, ihre `pattern_occurrences` trennen Beobachtungs- und Outcome-Zeit. `scenarios`/`targets` sowie `entry_candidates`/`invalidations` bewahren Evidenz und Provenance.

## Nächste sinnvolle Aufgabe

Zuerst eine interaktive Chartkalibrierung bauen: Plot-Rechteck und zwei Preisanker speichern, daraus Pixel↔Preis reproduzierbar transformieren und mit Tests absichern. Erst danach manuell bestätigte Zonen samt Provenance implementieren. Automatische Vision sollte auf diesen überprüfbaren Daten aufbauen.

## Bekannte Probleme

- WebP-Abmessungen werden noch nicht extrahiert; Annotation nutzt dann 1600×900 als SVG-Fallback.
- JPEG-Metadaten/Rotation werden nicht normalisiert.
- Upload ist JSON/Data-URL und benötigt rund 33 % mehr Request-Speicher.
- Annotationen können noch nicht gelöscht oder verändert werden.
- `outcomes.measured_from >= pattern_occurrences.outcome_start` muss in der künftigen Repository-Methode transaktional validiert werden; SQLite erlaubt dafür keinen Subquery-CHECK.
