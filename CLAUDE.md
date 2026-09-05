# Claude Code Übergabe

## Projektziel

Ein lokales, erklärbares ES-Futures-Research-Tool, das ATAS-Screenshots schrittweise über H4 → M15 → M1 verknüpft und wiederkehrende Strukturen statistisch untersucht. Es ist kein Signalgeber.

## Aktueller Stand

Phase 1 (Fundament) plus ein automatischer Chart-Vision-Pfad sind implementiert: Web-UI mit drei parallelen H4/M15/M1-Spalten, lokaler Bildspeicher, SQLite, Zeitmetadaten, Content-Deduplizierung, Replay-Read-Path und Tests. Jeder PNG-Screenshot wird beim Upload automatisch kalibriert (Preisachse per Bildverarbeitung + Digit-OCR gelesen), in echte Kerzen (OHLC) segmentiert, die bereits im Chart gezeichnete VWAP-Linie und Volumenprofil-Fläche werden ausgelesen, und daraus werden FVGs sowie mechanische Level-Reaktionen erkannt — alles deterministisch aus echten Pixelwerten, ohne erfundene Scores. Häufigkeiten sind reine Zählungen realer Treffer. JPEG/WebP werden gespeichert, aber noch nicht pixelanalysiert (nur PNG). Manuelles Einzeichnen von Zonen ist bewusst nicht mehr Teil der UI.

## Architektur und wichtige Dateien

- `ARCHITECTURE.md`: verbindlicher Architekturvorschlag und Integritätsregeln
- `src/db/schema.js`: initiales relationales Datenmodell plus `detected_*`-Tabellen der Vision-Engine
- `src/app.js`: transportnahe Validierung und Endpunkte (inkl. `/analysis`, `/patterns/frequency`)
- `src/repository.js`: Datenbankzugriffe; Replay-Queries müssen `asOf` erzwingen
- `src/domain/trading-calendar.js`: ISO-Wochen und Handelstagslogik
- `src/domain/image.js`: Upload-Decoding, Maße und Hashing
- `src/domain/png.js`: dependency-freier PNG-Pixeldecoder (zlib-basiert)
- `src/domain/digit-ocr.js`: 5x7-Template-OCR für Achsenbeschriftungen
- `src/domain/chart-calibration.js`: Plot-Bereich + Preisachse automatisch erkennen
- `src/domain/candle-segmentation.js`: Kerzenfarben erkennen, Pixel → OHLC
- `src/domain/level-detection.js`: VWAP/MA-Linie nachzeichnen, Volumenprofil-Zonen messen
- `src/domain/pattern-detection.js`: FVG- und Level-Reaktions-Regeln (deterministisch)
- `src/domain/chart-analysis.js`: verkettet die Vision-Pipeline zu einem Ergebnis
- `src/annotation-svg.js`: annotierte Bildkopie (Annotation-Endpunkte bestehen, UI nutzt sie aktuell nicht mehr)
- `public/`: UI ohne Build-System (drei Timeframe-Spalten + Erkennungs-Overlay)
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

Die automatische Kalibrierung/Segmentierung wurde nur gegen selbst gebaute synthetische Testcharts entwickelt (siehe `test/helpers/sample-chart.js`), nicht gegen echte ATAS-Screenshots — dafür fehlte in dieser Session der Datei-Zugriff. Erster Schritt: gegen echte Screenshots des Nutzers laufen lassen und Farbwerte/Schwellen in `candle-segmentation.js` und `level-detection.js` (Toleranzen, `minColumnCoverage`, `minSlots` etc.) nachjustieren. Siehe `TODO.md`.

## Bekannte Probleme

- Automatische Pixel-Analyse funktioniert nur für PNG; JPEG/WebP werden gespeichert, aber nicht kalibriert/segmentiert.
- WebP-Abmessungen werden noch nicht extrahiert; Annotation nutzt dann 1600×900 als SVG-Fallback.
- JPEG-Metadaten/Rotation werden nicht normalisiert.
- Upload ist JSON/Data-URL und benötigt rund 33 % mehr Request-Speicher.
- Digit-OCR (`digit-ocr.js`) ist ein grobes 5x7-Template-Matching, kein echtes OCR — bei ungewöhnlichen Schriftgrößen/-farben kann die Preisachse falsch gelesen werden; `chart_calibrations.price_slope` ist dann `null` und die Analyse bricht sauber ab, statt zu raten.
- Farbbasierte Kerzen-/Linien-/Zonen-Erkennung ist heuristisch (Clustering nach Spaltenabdeckung/Lauflänge) und wurde nicht gegen reale ATAS-Themes kalibriert.
- Es wird nur eine VWAP/MA-Linie pro Screenshot erkannt (die dominanteste durchgehende dünne Linie); mehrere gleichzeitig gezeichnete Linien werden nicht getrennt.
- Annotationen (Backend-Endpunkte bestehen weiter) können noch nicht gelöscht oder verändert werden; die UI bietet manuelles Zeichnen aktuell nicht mehr an.
- `outcomes.measured_from >= pattern_occurrences.outcome_start` muss in der künftigen Repository-Methode transaktional validiert werden; SQLite erlaubt dafür keinen Subquery-CHECK.
