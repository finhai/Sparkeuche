# Area 2 (`Einkauf & Wochenplan`) — Einfache Test-Checkliste (PC & Handy)

Diese Checkliste ist bewusst in **normaler Alltagssprache** geschrieben — jeder kann sie ohne technisches Wissen Schritt für Schritt durchklicken.

> **Wann ist Phase 2 abgeschlossen?** Erst wenn du alle wichtigen Punkte unten auf **PC und Smartphone** (`https://sparkueche.local`) getestet und im Chat bestätigt hast.

---

## 0. Testkonto sauber zurücksetzen (vor dem Test)

### Im Browser / Vorschau-Modus (ohne Server)
1. Öffne **Einstellungen** (Zahnrad oben rechts).
2. Klicke bei **Budget-Testkonto (€0 Spar-Simulation)** auf **Testkonto zurücksetzen** (bzw. **Testkonto starten**, falls noch nicht aktiv).
3. Ergebnis: 44 realistische Vorräte (davon 4 kritisch, mehrere angebrochen & 6 einzelne Eier), 2 Test-Kassenbons in der Inbox, 12 Wochenangebote und ein frischer 7-Tage-Plan — dein echtes Konto bleibt komplett unberührt.

### Auf dem lokalen Server (`sparkueche.local`)
```bash
# 1) Neueste Version laden & App neu starten
cd ~/Sparkueche-src
bash ./scripts/migrate_to_local_server.sh --pull

# 2) Testkonto komplett sauber neu aufsetzen (echte Haushaltskonten bleiben unberührt)
cd ~/Sparkueche
.venv/bin/python3 scripts/create_test_account.py --username testkonto --reset --prompt --seed-offers
```

---

## 1. Einfache Alltagschecks (einfach abhaken)

### A. Einkaufstage, Sonntage & „Egal“
- [ ] **Keine automatischen Sonntage:** Erstelle einen neuen 7-Tage-Plan (auch über ein Wochenende oder über Feiertage wie Weihnachten/Neujahr). Unter **Einkaufsvorschau & Termine** (Desktop) bzw. **Einkauf & Wache** (Handy) darf **kein** regulärer Einkauf auf **Sonntag** oder auf einen bundesweiten Feiertag (z. B. 25./26.12., 01.01.) fallen.
- [ ] **Feiertags- & Sonderöffnungs-Hinweis:** Wenn ein Plan direkt an einem Sonntag oder Feiertag startet, erklärt der Plan klar, dass die Läden zu sind und wann der nächste reguläre Einkaufstag ist. An **Heiligabend (24.12.)** und **Silvester (31.12.)** erscheint ein dezenter Hinweis („oft nur bis 14 Uhr“).
- [ ] **Keine Pflicht zur Wochentags-Wahl:** In **Plan anpassen → 1. Zeitraum & Budget** kannst du bei **Wunsch-Wochentage** alle Tage abwählen oder direkt auf **Egal** tippen — es wird **kein** Tag (wie früher „Mo“) automatisch erzwungen.
- [ ] **Sonntag klar markiert:** Die Taste **So** ist durchgestrichen mit Hinweis, dass reguläre Supermärkte sonntags geschlossen sind. Nur wer sie bewusst anklickt (z. B. verkaufsoffener Sonntag / Spätkauf), bekommt einen gelben Hinweis.

### B. Ausnahmen für einzelne Tage & einzelne Mahlzeiten
- [ ] **Gezielt nur eine Mahlzeit ändern:** Öffne **Plan anpassen → 2. Essenszeiten & Schicht → + Ausnahme**.
  - Wähle einen Tag, tippe unter **Gilt für:** nur auf **Abendessen**, stelle **+2** ein und klicke **Besuch (+2 P.)**.
  - Erzeuge den Plan neu: **Frühstück & Mittagessen** bleiben bei der normalen Portionszahl (z. B. `1 P.`), **nur Abendessen** skaliert auf `3 P.` (inkl. Zutaten & Kosten).
- [ ] **Nur mittags auswärts essen:** Wähle **Mittagessen** → **Auswärts essen**. Im fertigen Plan fällt **nur** das Mittagessen weg; Frühstück und Abendessen bleiben normal geplant.
- [ ] **Nur abends wenig Zeit:** Wähle **Abendessen** → **Wenig Zeit / Schnell**. Nur das Abendessen wird zeitlich kurz gehalten.
- [ ] **Klare Zusammenfassung:** In der Ausnahmen-Liste steht exakt, **was** geändert wurde (z. B. `Do 31.12. · Abendessen: 3 Portionen · Mittagessen: Auswärts`), und per **Entfernen** ist alles mit einem Tipp wieder weg.

### C. Ruhige Benutzeroberfläche & Vorrats-Rettung
- [ ] **Kein gelber Warnblock:** Weder vor noch nach dem Planen erscheint eine große gelbe Wand. Falls frische Vorräte knapp sind, gibt es nur eine **einzeilige, schließbare Leiste** mit **Alle vorziehen** / **Einplanen**.
- [ ] **Kopfzeile stimmt immer:** Das Budget oben im **Plan-Assistent** stimmt exakt mit dem Budgetziel des aktuellen Plans überein (kein Widerspruch mehr zwischen z. B. `10 €` und `30 €`).
- [ ] **Schmand passt zu echten Rezepten:** Offener **Schmand** wird nicht mehr fälschlich mit süßen Aufstrichen wie Nutella verwechselt, sondern plant echte Gerichte (z. B. Ofenkartoffeln mit Kräuter-Schmand oder Elsässer Schmand-Toast).

### D. Abwechslung, Budget & Einkaufsliste
- [ ] **Großzügiges Budget = bunte Woche:** Mit normalem/höherem Budget (z. B. `60 €` für 7 Tage) zeigt der Plan abwechslungsreiche Gerichte statt dauernd das Gleiche.
- [ ] **Knappes Budget = Vorrat zuerst:** Mit niedrigem Budget (z. B. `12 €` für 7 Tage) nutzt der Plan gezielt vorhandene Vorräte, um unter dem Limit zu bleiben.
- [ ] **Lebensmodelle klappen:** **Ohne Job / Flexibel**, **Frühstück mittags (Brunch / 16:8)**, **1 Hauptmahlzeit (OMAD)** und **Spätschicht/Nachtschicht** funktionieren ohne Absturz und lassen sich sauber zurückstellen.
- [ ] **Angebote gruppiert:** Unter **Angebote** steht derselbe Artikel nur einmal mit dem günstigsten Markt zuerst; per **+N weitere Märkte** siehst du die anderen Läden sortiert nach Preisunterschied.
- [ ] **Supermarkt-Laufweg & Handy-Gesten:** In der **Einkaufsliste → Abteilung** stehen Obst/Gemüse, Kühlung, Fleisch und Trockenware in sinnvoller Reihenfolge. Auf dem Handy funktioniert Wischen nach rechts (abhaken) und links (löschen).

### E. Einheiten im Koch-Modus (`Kochen`)
- [ ] **Metrisch ↔ Imperial:** Im Koch-Modus schaltet `g / ml / °C` ↔ `oz / cup / °F` Zutaten **und** Mengen in den Schritten um (Stückzahlen wie `2 Eier` bleiben unverändert) und bleibt nach dem Neuladen erhalten.

---

## 2. Weitere Alltagsszenarien (bereits berücksichtigt & Ideen für später)

**Schon im Planer gelöst:**
1. **Sonntage & bundesweite Feiertage** (inkl. bewegliche Oster-/Pfingsttage, Weihnachten & Neujahr).
2. **Früher Ladenschluss an Heiligabend (24.12.) & Silvester (31.12.)** als Hinweis auf dem Einkaufstag.
3. **Planstart an einem geschlossenen Tag** (z. B. Sonntag): Plan stürzt nicht ab, weicht auf Vorräte aus und legt den ersten Einkauf auf den nächsten offenen Werktag.
4. **Mahlzeitenspezifische Ausnahmen** (Besuch nur abends, auswärts nur mittags, wenig Zeit nur abends).
5. **Keine Einkaufstags-Präferenz (`Egal`)** statt erzwungenem Montag.

**Sinnvolle nächste Szenarien (für Feedback / spätere Phasen):**
- **Regionale Feiertage nach Bundesland** (z. B. *Fronleichnam*, *Allerheiligen*, *Heilige Drei Könige*, *Reformationstag*).
- **Unverträglichkeiten einzelner Gäste** (z. B. „Samstagabend Besuch isst vegetarisch / laktosefrei“, ohne das eigene Wochenprofil zu ändern).
- **Wochenend-Vorkochen für die Arbeitswoche** (z. B. Sonntag bewusst 3–4 Portionen kochen, damit Mo/Di Mittag fertig ist).
- **Langes Feiertags-Wochenende vorplanen** (Donnerstag bewusst für Karfreitag + Ostern einkaufen — Frische für 4 Tage).
- **Haushalts- & Pfand-Budget getrennt** von reinem Lebensmittel-Budget (Klopapier, Waschmittel, Pfandflaschen).
- **Mehrtagige Rezepte mit Vorlaufzeit** (Sauerteig, marinieren — bereits für Area 3 vorgemerkt).

---

## 3. Kurzes Feedback nach dem Test (einfach antworten)

1. **Was hat auf PC & Handy direkt gut geklappt?**
2. **Wo hat noch etwas gestört, gewirkt wie doppelt oder war schwer zu verstehen?**
3. **Welches Alltagsszenario fehlt dir persönlich noch?**

---

## 4. Automatisierte Prüfliste (für Entwickler)

```bash
npx --yes tsx --test src/lib/area2Scenarios.test.ts src/lib/smartPlanner.test.ts src/lib/aisleOrder.test.ts src/lib/offerGrouping.test.ts src/lib/cookingUnits.test.ts src/lib/recipeShoppingOptimizer.test.ts src/lib/budgetTestAccount.test.ts
```
