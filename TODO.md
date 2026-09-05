# TODO

Priorisiert, oben = als nächstes.

1. **Gegen echte ATAS-Screenshots kalibrieren.** Die automatische Chart-Vision-Pipeline (`chart-calibration.js`, `candle-segmentation.js`, `level-detection.js`) wurde nur gegen selbst gebaute synthetische Testcharts entwickelt — es gab in der Entwicklungs-Session keinen Datei-Zugriff auf echte Screenshots. Lokal mit echten H4/M15/M1-Screenshots laufen lassen, Fehlklassifikationen sammeln und Farbtoleranzen/Schwellen (`tolerance`, `minColumnCoverage`, `minSlots`, `maxAvgSlotWidth`, `minColumnCoverage` in `detectLineColor`) nachjustieren.
2. **JPEG/WebP-Pixelanalyse.** `png.js` deckt nur PNG ab; für JPEG/WebP-Uploads läuft aktuell keine automatische Analyse. Entweder einen JPEG-Decoder ergänzen (kein WebP-Byte-Format ist trivial ohne Bibliothek) oder Nutzer klar anleiten, Screenshots als PNG zu exportieren.
3. **Mehrere gleichzeitig gezeichnete Linien trennen.** Aktuell wird nur eine dominante dünne Linie pro Screenshot erkannt (z. B. VWAP). Wenn mehrere Linien (z. B. VWAP + Vortages-VWAP) gleichzeitig sichtbar sind, werden sie vermischt oder nur eine erkannt.
4. **Digit-OCR robuster machen oder durch manuelle Bestätigung absichern.** `digit-ocr.js` ist grobes 5x7-Template-Matching. Bei Fehllesungen bricht die Kalibrierung sauber ab (kein Rateergebnis), aber es gibt noch keine UI, um eine fehlgeschlagene Kalibrierung manuell zu korrigieren.
5. **WebP-Abmessungen extrahieren.** `src/domain/image.js` nutzt aktuell einen 1600×900-Fallback für WebP; VP8/VP8L/VP8X-Header parsen.
6. **JPEG-Rotation/Orientierung normalisieren.** EXIF-Orientation lesen und vor dem Speichern der Maße berücksichtigen.
7. **Multipart-Upload statt JSON/Data-URL**, um den ~33 % Speicher-Overhead beim Upload zu vermeiden.
8. **Manuell bestätigte Zonen samt Provenance** (die ursprünglich für Phase 1 geplante manuelle Alternative) — optional, falls die automatische Erkennung für bestimmte Zonentypen nicht ausreicht. `zones`/`zone_tests` aus dem initialen Schema stehen dafür bereit.
9. **`outcomes.measured_from >= pattern_occurrences.outcome_start` transaktional validieren.** SQLite erlaubt keinen Subquery-CHECK; Validierung gehört in die künftige Repository-Methode, die `outcomes` schreibt.
10. **Walk-forward Evaluation / echte Outcome-Statistik.** Sobald genug Screenshots mit erkannten Mustern vorliegen: tatsächliche Preisentwicklung nach einer Reaktion/einem FVG messen (nicht nur Häufigkeit des Musters selbst), mit striktem Zeit-Split.
