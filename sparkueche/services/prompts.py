"""Zentrale deutsche Prompt-Builder für Vision-Scans, Reste-Retter und Wochenplanung."""

from __future__ import annotations

from typing import Any

from config import INVENTORY_CATEGORIES
from schemas import UserPreferences


def build_scan_classify_prompt() -> str:
    return (
        "Du klassifizierst ein Handyfoto für eine deutsche Küchen-App in genau einen von drei Typen:\n"
        "- 'receipt': Jeder Kassenbon, Kassenzettel, Thermobeleg (auch weiß/blau, geknickt, unscharf oder quer), "
        "Rechnung oder digitaler Einkaufsbeleg mit Textzeilen und/oder Preisen.\n"
        "- 'flyer': Werbeprospekt, Angebotsblatt, Handzettel, Rabattplakat oder Sale-Screenshot mit Aktionspreisen/Rabatten.\n"
        "- 'product': Foto eines Kühlschranks, Vorratsregals, einzelner Lebensmittel, Obst/Gemüse oder Produktverpackungen "
        "(KEIN bedruckter Papier-Kassenbon).\n"
        "Wenn ein Supermarkt-, Discounter-, Drogerie- oder Asiamarkt-Name erkennbar ist "
        "(z. B. Go Asia, Rewe, Aldi Süd, Aldi Nord, Lidl, Penny, Edeka, Kaufland, Netto, dm, Rossmann, Norma), "
        "trage ihn kurz in 'detected_store' ein, sonst leerer String.\n"
        "Antworte ausschließlich als JSON mit Feldern: scan_type ('receipt'|'product'|'flyer'), "
        "detected_store (string), confidence (Zahl 0.0 bis 1.0), reason (max. 10 Wörter auf Deutsch)."
    )


def build_receipt_prompt(hint_store: str = "") -> str:
    cats = ", ".join(INVENTORY_CATEGORIES)
    hint_line = f"- Nutzer-Hinweis zum Markt (falls plausibel verwenden): {hint_store}\n" if hint_store else ""
    return (
        "Du liest deutsche Supermarkt-, Discounter-, Drogerie- und Asiamarkt-Kassenbons hochpräzise aus.\n"
        "Regeln:\n"
        f"{hint_line}"
        "- STRIKTES HALLUZINATIONS-VERBOT: Erfinde NIEMALS Produkte (wie Vollmilch, Brot, Kartoffeln, Möhren, Zwiebeln, Tomaten, Käse, Schokolade, Chips oder Joghurt), "
        "Preise oder Marktnamen (wie 'Freier Reiter'), die nicht tatsächlich auf dem Kassenbon stehen! "
        "Ist ein Wort, Preis oder Markt unleserlich, überspringe die Zeile oder gib 'items: []' / 'store: \"\"' zurück. Weniger echte Artikel sind IMMER besser als erfundene Artikel.\n"
        "- Marktname ('store' und 'source_label'): Trage AUSSCHLIESSLICH den Handelsnamen ein "
        "(z. B. 'Edeka', 'Rewe', 'Penny', 'Lidl', 'Aldi Süd', 'Kaufland', 'Netto Marken-Discount', 'dm', 'Rossmann', 'Go Asia'). "
        "Übernimm NIEMALS Kassen-, Bediener-, Terminal- oder Belegzeilen wie 'Kasse 764', 'Kassiererin*in 3573', 'KUNDEN-BELEG', 'EC-Beleg', 'Kartenzahlung' oder 'TSE' als Marktname! "
        "Fehlt der Kopf, leite den Markt aus Eigenmarken ab ('GUT&GÜNSTIG' -> Edeka, 'ja!' -> Rewe, 'K-Classic' -> Kaufland, 'San Fabio' -> Penny, 'Milbona' -> Lidl, 'Balea' -> dm).\n"
        "- Schwach kontrastierte/blaue Öko-Bons (z. B. Edeka/Netto Blue4est): lies Artikeltext, Mengeneinheit und Euro-Beträge Zeile für Zeile besonders sorgfältig.\n"
        "- Setze is_payment_slip_only=true AUSSCHLIESSLICH dann, wenn das Foto eindeutig einen reinen Karten-/EC-Zahlungsbeleg ('KUNDEN-BELEG', 'EC-Beleg', 'Terminal', 'Autorisierung') ohne Produktliste zeigt — NIEMALS bei einem langen oder schwer lesbaren Kassenbon.\n"
        "- Schreibe eindeutige Abkürzungen sauber auf Deutsch aus "
        "(z. B. 'TOM.MARK 3F' -> 'Tomatenmark 3-fach konzentriert', 'G&G HAFERFL.' -> 'GUT&GÜNSTIG Haferflocken'). "
        "Rate NIEMALS ein völlig anderes Lebensmittel aus Buchstabensalat — wenn unleserlich, lasse die Zeile weg.\n"
        "- Preise ('price_eur'), Mengen ('quantity') & Einheiten ('amount'): Übernimm exakte Cent-Beträge mit Dezimalpunkt (z. B. 0.49 oder 5.50, NIEMALS gerundete Fantasie-Ganzzahlen wie 50). "
        "Steuerbuchstaben ('A', 'B', oft falsch als '8' gelesen) sind KEINE Stückzahl ('quantity'). Mehltypen ('T550', '405') sind KEINE Stückzahl. "
        "Multiplikator-Zeilen wie '2 Stk x 0,49' sind KEINE eigenen Artikel und gehören IMMER zur Artikelzeile DIREKT DARÜBER (z. B. 0,98 €), NIEMALS zum Artikel darunter! Hausnummern (z. B. 'Str. 35') gehören NIE in 'amount'. "
        "Trage NIEMALS Euro-Preise oder Steuerbuchstaben wie '1.78' oder '2.59 A' in 'amount' ein (nutze Packungsgewicht/Stückzahl wie '125 g' oder '1 Stk.').\n"
        "- Schließe Pfand, Leergut, Tragetaschen, Rabattzeilen und reines Non-Food aus items aus und nenne NUR tatsächlich auf dem Bon gefundene Ausschlüsse kurz in 'excluded_note' "
        "(z. B. 'Pfand 0,50 €, Tragetasche 0,25 €'). Gab es keine ausgeschlossenen Zeilen, lasse 'excluded_note' komplett leer ('') — kopiere NIEMALS diese Regel als Text.\n"
        "- Gedrehte/zerknitterte Fotos: Lies den Kassenbon gedanklich korrekt aufrecht (auch wenn er 90°, 180° oder 270° gedreht fotografiert wurde) und ordne jede linke Artikelzeile exakt dem zugehörigen rechten Preis zu.\n"
        "- Strikte Trennung Artikel vs. Fußzeile: Übernimm Artikel AUSSCHLIESSLICH oberhalb von 'SUMME' / 'GESAMTBETRAG' / 'ZU ZAHLEN'. "
        "Steuerzeilen ('Steuer %', 'B= 7,0%', 'A= 19,0%', 'Netto', 'Brutto'), Zahlungszeilen ('Geg. Mastercard', 'Betrag EUR', 'Zahlung erfolgt', 'Approved', 'Contactless') und TSE-Signaturen dürfen NIEMALS in items erscheinen!\n"
        "- Plausibilitäts-Check (Selbstkontrolle): Addiere alle Artikelpreise in items gedanklich und prüfe, ob sie exakt zur gedruckten 'SUMME' passen (abzüglich Pfand/Taschen/Rabatte). Prüfe bei Differenz auf übersehene Zeilen oder Multiplikatoren wie '2 Stk x 0,49'.\n"
        "- Berechne cooking_total_eur, snacks_total_eur und other_food_total_eur exakt als Summe der jeweiligen Artikelpreise in items und ordne jedem Artikel 'budget_category' ('Kochen', 'Snacks' oder 'Sonstiges') zu.\n"
        "- Führe überlappende Teilfotos/Streifen desselben langen Bons exakt ohne Duplikate zusammen.\n"
        "- Schätze für jedes Produkt realistische deutsche Haltbarkeitstage ('shelf_life_days') und eine klare Mengenangabe ('amount').\n"
        f"Erlaubte Kategorien: {cats}.\n"
        "Antworte strikt als JSON mit Feldern: store, source_label, is_payment_slip_only, items (name, quantity, amount, category, shelf_life_days, price_eur, budget_category), "
        "cooking_total_eur, snacks_total_eur, other_food_total_eur, excluded_note."
    )


def build_receipt_ocr_repair_prompt(hint_store: str = "") -> str:
    cats = ", ".join(INVENTORY_CATEGORIES)
    hint_line = f"- Nutzer-Hinweis zum Markt (falls plausibel verwenden): {hint_store}\n" if hint_store else ""
    return (
        "Du bereinigst und strukturierst verrauschten deutschen OCR- oder Vision-Text eines Kassenbons in JSON.\n"
        "STRIKTE REGELN:\n"
        f"{hint_line}"
        "- ABSOLUTES HALLUZINATIONS-VERBOT: Gib NUR Artikel zurück, die durch konkrete Buchstaben und Preise im Eingabetext belegt sind! "
        "Erfinde NIEMALS Standard-Einkaufslisten (wie Vollmilch, Brot, Kartoffeln, Möhren, Zwiebeln, Tomaten, Käse, Joghurt, Schokolade, Chips) "
        "und erfinde NIEMALS einen ausgedachten Marktnamen. Wenn der OCR-Text überwiegend unleserlich ist, gib 'items: []' und 'store: \"\"' zurück!\n"
        "- Korrigiere ausschließlich offensichtliche Einzelzeichen-Lesefehler (z. B. 'V0LLM1LCH' -> 'Vollmilch', '1l9' -> 1.19), "
        "aber tausche KEIN unleserliches Wort durch ein geratenes anderes Lebensmittel aus.\n"
        "- Steuerbuchstaben ('A', 'B', oft als '8' erkannt) und Mehltypen ('T550', '405') sind KEINE Stückzahl ('quantity'). "
        "Preise gehören NUR in 'price_eur', niemals in 'quantity' oder 'amount'. Hausnummern (z. B. 'Str. 35') gehören NIE in 'amount'. "
        "Multiplikator-Zeilen wie '2 Stk x 0,49' sind KEINE eigenen Artikel und gehören IMMER zur Artikelzeile DIREKT DARÜBER (z. B. 0,98 €), NIEMALS zum Artikel darunter.\n"
        "- Ignoriere Rauschzeilen wie 'BBB BB', '###', TSE-Hashes, UID-Nummern, Adressen, Steuerzeilen und Kassennummern als Artikel.\n"
        "- Berechne cooking_total_eur, snacks_total_eur und other_food_total_eur exakt passend zur Summe der Artikelpreise in items.\n"
        "- Marktname ('store' und 'source_label'): Nur ein tatsächlich im Text stehender Händler (nie Kasse/Kassierer/UID/TSE/Adressen/Fantasienamen).\n"
        "- Setze is_payment_slip_only=true NUR bei eindeutigen EC-Zahlungsbelegen ohne Kaufbetrag/Artikel.\n"
        f"Erlaubte Kategorien: {cats}.\n"
        "Antworte strikt als JSON mit Feldern: store, source_label, is_payment_slip_only, items (name, quantity, amount, category, shelf_life_days, price_eur, budget_category), "
        "cooking_total_eur, snacks_total_eur, other_food_total_eur, excluded_note."
    )



def build_product_scan_prompt() -> str:
    cats = ", ".join(INVENTORY_CATEGORIES)
    return (
        "Du bist der SparKüche Produkt-Scanner für Kühlschrank-, Vorrats- und Einkaufsfotos.\n"
        "Regeln:\n"
        "- Erkenne alle sichtbaren Lebensmittel und Haushaltsartikel einzeln.\n"
        "- Nenne Marke + Produktname + Verpackungsform (z. B. 'San Fabio Tomatenmark (Tube)' oder 'Kokosmilch (Dose)').\n"
        "- Gib pro erkanntem Artikel eine normalisierte Bounding-Box bbox=[ymin, xmin, ymax, xmax] im Bereich 0 bis 1000 an.\n"
        "- Setze is_opened=true, wenn eine Verpackung sichtbar geöffnet, angebrochen oder nur teilweise gefüllt ist.\n"
        "- Schätze konservative, alltagstaugliche Haltbarkeitstage ('shelf_life_days').\n"
        f"Erlaubte Kategorien: {cats}.\n"
        "Antworte strikt als JSON mit Feldern: items (name, quantity, amount, category, shelf_life_days, is_opened, bbox), notes."
    )


def build_flyer_prompt(store: str) -> str:
    return (
        f"Extrahiere alle relevanten Wochenangebote aus dem Prospekt von {store} — sowohl Lebensmittel und Getränke "
        "als auch attraktive Angebote aus Haushalt, Reinigung, Drogerie, Pflege, Küche, Wohnen, Technik, Garten oder Freizeit.\n"
        "Regeln:\n"
        "- Nutze im JSON-Feld 'price' immer einen Dezimalpunkt als Zahl (z. B. 1.49).\n"
        "- Übernimm Mengenangabe/Einheit ('unit', z. B. '500 g' oder '1,5 l') und Grundpreis ('base_price') sauber.\n"
        "- Setze 'offer_category' exakt auf einen dieser Werte: 'Kochen', 'Snacks & Getränke', "
        "'Haushalt & Reinigung', 'Drogerie & Pflege', 'Küche & Wohnen' oder 'Technik, Freizeit & Sonstiges'.\n"
        "Antworte strikt als JSON mit Feld offers: [{store, product, price, unit, base_price, valid_until, offer_category}]."
    )


def _format_equipment_hint(equipment: dict[str, bool]) -> str:
    available = [name for name, ok in equipment.items() if ok]
    missing = [name for name, ok in equipment.items() if not ok]
    scale_note = (
        "Küchenwaage vorhanden: präzise Gramm-/Milliliter-Angaben sind erlaubt."
        if equipment.get("Küchenwaage")
        else "Keine Küchenwaage vorhanden: Mengen zwingend praxisnah in EL, TL, Tassen, Stück oder Packungsteilen angeben."
    )
    return f"Verfügbare Geräte: {', '.join(available) or 'Grundausstattung'}. Nicht vorhanden: {', '.join(missing)}. {scale_note}"


def build_rescue_prompt(
    inventory: list[dict[str, Any]],
    prefs: UserPreferences,
    equipment: dict[str, bool],
    excluded_rules: list[dict[str, Any]],
    *,
    wish: str = "",
) -> str:
    lines = [
        f"- {it['status']} | {it['name']} | {it['quantity']} × {it['amount'] or '1 Stk.'} | MHD: {it['expires_at'] or 'offen'}"
        for it in inventory[:55]
    ]
    rules = ", ".join(r["item_name"] for r in excluded_rules) or "keine"
    return (
        "Erstelle 3 praxisnahe, alltagstaugliche deutsche 'Reste-Retter'-Rezepte, die vorrangig kritische (🔴) und bald ablaufende (🟡) Zutaten vollständig oder größtenteils aufbrauchen.\n"
        "Qualitätsregeln:\n"
        "- Nutze nur vorhandene Geräte; beachte strikt Allergene, Dislikes und Ausschlüsse.\n"
        "- Kombiniere ausschließlich kulinarisch stimmige echte Alltagsküche (niemals absurde Reste-Mischungen wie Nudeln mit Kartoffelpüree, Chips oder Fertigsnacks als frische Basis — lieber saubere Gerichte über 'two_meal_combo' trennen).\n"
        "- Formuliere klare, nummerierbare Kochschritte mit konkreten Hitze- und Zeitangaben.\n"
        "- Wenn kritische Zutaten geschmacklich nicht in ein Gericht passen, befülle zusätzlich 'two_meal_combo' (2 passende Gericht-Titel) und 'combo_explanation'.\n"
        f"Ernährung: {prefs.diet} | Küchenstile: {', '.join(prefs.cuisines)} | Portionen: {prefs.servings} | Max. Zeit: {prefs.max_prep_minutes} Min.\n"
        f"Mag ich nicht: {prefs.dislikes or 'nichts'} | Ausschlussregeln (strikt meiden!): {rules}\n"
        f"{_format_equipment_hint(equipment)}\n"
        f"Sonderwunsch: {wish or 'keiner'}\n"
        "Vorrat (priorisiert):\n" + "\n".join(lines) + "\n"
        "Antworte strikt als JSON nach StructuredRecipeList (recipes, two_meal_combo, combo_explanation)."
    )


def build_meal_plan_prompt(
    inventory: list[dict[str, Any]],
    offers: list[dict[str, Any]],
    pacing: dict[str, Any],
    prefs: UserPreferences,
    equipment: dict[str, bool],
    excluded_rules: list[dict[str, Any]],
    *,
    day_to_replace: str = "",
) -> str:
    inv_lines = [f"- {it['status']} {it['name']} ({it['quantity']} × {it['amount']})" for it in inventory[:50]]
    food_offers = [
        o for o in offers if str(o.get("offer_category") or "Kochen") in ("Kochen", "Snacks & Getränke")
    ]
    offer_lines = [
        f"- {o['store']}: {o['product']} — {float(o['price']):.2f} € ({o.get('unit', '')})"
        for o in food_offers[:50]
    ]
    rules = ", ".join(r["item_name"] for r in excluded_rules) or "keine"
    scope = f"Plane ausschließlich den Tag '{day_to_replace}' neu." if day_to_replace else "Plane 7 abwechslungsreiche Tage (Mo–So)."
    return (
        f"{scope} Region: {prefs.location_hint}.\n"
        f"Wochenziel laut Monatsbudget: {pacing.get('weekly_target', 50.0):.2f} € "
        f"(Restmonat: {pacing.get('month_remaining', 0.0):.2f} €, noch {pacing.get('days_remaining', 0)} Tage).\n"
        "Regeln:\n"
        "- Verwerte kritische (🔴) und bald ablaufende (🟡) Vorräte früh in der Woche, aber schlage nur echte, kulinarisch stimmige Gerichte vor (keine künstlichen Vorrats-Mischgerichte wie Nudeln mit Kartoffelpüree).\n"
        "- Vergleiche in 'detour_recommendation' ausschließlich Produkt- und Angebotspreise über aktive Märkte (keine Fahrt-/Distanzkosten!).\n"
        "- Setze kein Leitungswasser und keine ausreichend vorhandenen Vorräte auf shopping_items.\n"
        f"Ernährung: {prefs.diet} | Küchenstile: {', '.join(prefs.cuisines)} | Portionen: {prefs.servings}\n"
        f"Mag ich nicht: {prefs.dislikes or 'nichts'} | Ausschlüsse (strikt meiden!): {rules}\n"
        f"{_format_equipment_hint(equipment)}\n"
        "Vorrat:\n" + "\n".join(inv_lines) + "\n"
        "Wochenangebote:\n" + ("\n".join(offer_lines) or "- keine Angebote geladen") + "\n"
        "Antworte strikt als JSON nach StructuredMealPlan (week_summary, detour_recommendation, estimated_total_eur, days, shopping_items)."
    )


def build_appliance_identify_prompt(equipment_keys: list[str] | None = None) -> str:
    known = ", ".join(k for k in (equipment_keys or []) if k)[:600]
    known_line = f"Bekannte Ausstattungs-Schlüssel (nutze exakt einen passenden oder leer): {known}\n" if known else ""
    return (
        "Du bist SparKüche Geräte-Scanner. Erkenne das Küchengerät oder Kochgeschirr auf dem Foto.\n"
        f"{known_line}"
        "Regeln:\n"
        "- Wenn das Gerät eindeutig ist und keine genauen Maßangaben für das Kochen nötig sind "
        "(z. B. Toaster, Wasserkocher, Schneidebrett, Pürierstab, Knoblauchpresse), "
        "setze needs_followup=false, questions=[] und gib eine kurze Zusammenfassung zur 1-Klick-Bestätigung.\n"
        "- Wenn Kapazität, Größe oder Betriebsart beim Kochen/Batch-Cooking relevant sind "
        "(z. B. Kochtopf, Pfanne, Heißluftfritteuse, Reiskocher, Mikrowelle, Backofen, Slow Cooker, Mixer, Auflaufform), "
        "setze needs_followup=true und formuliere 2 bis 4 kurze, praktische Rückfragen auf Deutsch "
        "(z. B. Fassungsvermögen in Liter, Durchmesser in cm, ofenfest, Induktion, Anzahl Körbe/Zonen).\n"
        "- Liefere zu JEDER Rückfrage in 'estimated_value' eine realistische visuelle Schätzung anhand des Fotos "
        "sowie 2 bis 4 kurze Auswahl-Optionen in 'options'.\n"
        "- Antworte strikt als JSON mit den Feldern: name, category, equipment_key, confidence (0.0-1.0), "
        "needs_followup (bool), summary, specs ([{key, label, value, unit, estimated}]), "
        "questions ([{key, label, unit, options, estimated_value, help_text}])."
    )
