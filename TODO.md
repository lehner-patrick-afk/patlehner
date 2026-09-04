# TODO

Priorisiert, oben = als nächstes.

1. **Interaktive Chartkalibrierung.** Plot-Rechteck und zwei Preisanker pro Screenshot erfassen und speichern; Pixel↔Preis-Transformation reproduzierbar implementieren und mit Tests absichern. Voraussetzung für alles Folgende.
2. **Manuell bestätigte Zonen samt Provenance.** Erst nach (1). Nutzer markiert eine Zone auf Basis der Kalibrierung; `zones`/`zone_tests` werden befüllt, `merged_into_zone_id` für Überlappungen genutzt.
3. **WebP-Abmessungen extrahieren.** `src/domain/image.js` nutzt aktuell einen 1600×900-Fallback für WebP; VP8/VP8L/VP8X-Header parsen.
4. **JPEG-Rotation/Orientierung normalisieren.** EXIF-Orientation lesen und vor dem Speichern der Maße berücksichtigen.
5. **Multipart-Upload statt JSON/Data-URL**, um den ~33 % Speicher-Overhead beim Upload zu vermeiden.
6. **Annotationen bearbeiten/löschen.** Aktuell nur Anlegen möglich.
7. **`outcomes.measured_from >= pattern_occurrences.outcome_start` transaktional validieren.** SQLite erlaubt keinen Subquery-CHECK; Validierung gehört in die künftige Repository-Methode, die `outcomes` schreibt.
8. **Pattern Discovery / Embeddings / Similarity.** Erst nach stabiler Zonen- und Feature-Grundlage; siehe `ARCHITECTURE.md` Abschnitt „Geplanter Analysepfad“. Keine Fake-Scores in der UI, bis dies real implementiert ist.
9. **Walk-forward Evaluation** statt zufälliger Train/Test-Mischung, sobald genug Outcomes vorliegen.
