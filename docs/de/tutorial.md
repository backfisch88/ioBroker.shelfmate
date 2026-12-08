# ShelfMate – Anleitung

Mit ShelfMate verwaltest du deine Vorräte direkt in ioBroker. Diese Anleitung zeigt dir, wie du Produkte anlegst, Bestände verwaltest, Barcodes scannst und die verschiedenen Funktionen nutzt.

Alle Einstellungen, Voraussetzungen und Datenpunkte findest du in der [README](../../README.de.md).

English version: [Tutorial](../en/tutorial.md)

---

## Inhalt

1. [Die App im Überblick](#die-app-im-überblick)
2. [Produkte bearbeiten](#produkte-bearbeiten)
3. [Automatische Haltbarkeit und Funken-Symbol](#automatische-haltbarkeit-und-funken-symbol)
4. [Produktdaten aktualisieren](#produktdaten-aktualisieren)
5. [Einlagern, entnehmen und verschieben](#einlagern-entnehmen-und-verschieben)
6. [Lagerorte anlegen](#lagerorte-anlegen)
7. [Produkte ohne Barcode](#produkte-ohne-barcode)
8. [Bücher, Zeitschriften, Noten und Medikamente](#bücher-zeitschriften-noten-und-medikamente)
9. [Mindestbestand und Einkaufsliste](#mindestbestand-und-einkaufsliste)
10. [Mindesthaltbarkeit](#mindesthaltbarkeit)
11. [Einkaufslisten-Modi](#einkaufslisten-modi)
12. [Zutaten prüfen](#zutaten-prüfen)
13. [Ein ganzes Regal einräumen](#ein-ganzes-regal-einräumen)
14. [Inventur durchführen](#inventur-durchführen)
15. [Scanner-Modus ohne App](#scanner-modus-ohne-app)
16. [Vorschläge](#vorschläge)
17. [Benachrichtigungen](#benachrichtigungen)
18. [Export und Backup](#export-und-backup)
19. [Offline-Modus](#offline-modus)
20. [HTTPS und Zertifikate](#https-und-zertifikate)
21. [Angebote](#angebote)
22. [Etiketten drucken](#etiketten-drucken)
23. [Darstellung](#darstellung)

---

## Die App im Überblick

### Übersicht

Auf der Startseite siehst du deine Produkte und deren Bestand.

Über die Suche findest du Produkte anhand von Namen, Marken oder Tags. Bereits während der Eingabe erscheinen passende Vorschläge. Mit × kannst du die Suche zurücksetzen.

Zusätzlich stehen verschiedene Filter zur Verfügung:

- Bereich: Zeigt nur Produkte aus einem bestimmten Lagerbereich.
- Lagerort: Filtert nach einem einzelnen Regal, Schrank oder Fach.
- Kategorie: Zeigt Produkte einer bestimmten Kategorie.
- Status: Filtert nach geöffneten, bald ablaufenden, abgelaufenen, nachzukaufenden oder leeren Produkten.
- Tags: Häufig verwendete Suchbegriffe lassen sich direkt auswählen.

Ein erneuter Tipp auf einen aktiven Status oder Tag hebt den jeweiligen Filter wieder auf.

Produktgruppen werden zusammengefasst dargestellt. Über das kleine Dreieck kannst du die enthaltenen Produkte aufklappen.

Die Liste ist sortiert: Zuerst kommen Produkte, die bald ablaufen oder abgelaufen sind, danach geöffnete Produkte, danach alle anderen (nachzukaufende zuerst). Leere Produkte stehen ganz unten.

Beim Zurückkehren von einer Produktseite landest du wieder an deiner vorherigen Position in der Übersicht.

<p align="center"><img src="../images/filterOpen.jpg" width="250"><br><sub>Die Status-Filter und Tags über der Liste. Der rote Rahmen zeigt den aktiven Filter „Geöffnet“.</sub></p>

Der Scan-Knopf liegt auf jedem Reiter über der Leiste und klappt beim Scrollen zusammen. Wer ihn nicht braucht, schaltet ihn unter Einstellungen → Bedienung → Scan-Knopf aus. Die Einstellung gilt nur für dieses Gerät.

### Produktseite

Auf der Produktseite findest du den Gesamtbestand, die Lagerorte und – sofern aktiviert – die Haltbarkeitsdaten.

Abgelaufene und bald ablaufende Produkte werden farblich hervorgehoben.

Sind Standardwerte vorhanden, zeigt ShelfMate beispielsweise:

Standard-Haltbarkeit 365 Tage · nach dem Öffnen 90 Tage

Darunter stehen die verfügbaren Aktionen in fester Reihenfolge:

1. Einlagern / Entnehmen
2. Verschieben / Öffnen / Öffnen rückgängig, sofern verfügbar
3. Zur Einkaufsliste – bei bereits eingetragenen Produkten mit Haken
4. Etiketten drucken – welche Knöpfe erscheinen, stellst du in den Instanz-Einstellungen im ioBroker-Admin unter „Etiketten“ ein
5. Bearbeiten / Löschen

---

<p align="center"><img src="../images/productButtons.jpg" width="250"><br><sub>Die Produktseite mit Bestand, Lagerorten und Knöpfen. Mit „Einlagern“ und „Entnehmen“ (rot) buchst du den Bestand.</sub></p>

## Produkte bearbeiten

Über Bearbeiten öffnest du die Produkteinstellungen.

Wenn du ein Produkt von Hand anlegst, schlägt ShelfMate beim Tippen des Namens passende Produkte aus einer fertigen Liste vor. Wenn du zum Beispiel `Sch` eingibst, erscheint unter anderem Schokolade. Ein Tipp auf den Vorschlag übernimmt den Namen und setzt die Kategorie, falls du noch keine gewählt hast. Bei Produkten aus Open Food Facts gibt es keine Vorschläge, dort kommt der Name von dort.

Das Formular ist in fünf aufklappbare Bereiche unterteilt. Geschlossene Bereiche zeigen eine kurze Zusammenfassung, beispielsweise `Packung · 400g · min 1`.

| Bereich | Einstellungen |
| --- | --- |
| Grunddaten | Produktname, Marke, Bild und Kategorie |
| Bestand | Stück, Gewicht oder Volumen, Einheit, Packungsinhalt und Mindestbestand |
| Gruppe & Tags | Produktgruppe und zusätzliche Suchbegriffe |
| Haltbarkeit | MHD, Standard-Haltbarkeit und Haltbarkeit nach dem Öffnen |
| Mehr | Barcode, eigene EAN, Nutri-Score, Bild-Link und Open Food Facts |

Die Grunddaten sind standardmäßig geöffnet, bei neuen Produkten zusätzlich der Bereich „Bestand“.

<p align="center"><img src="../images/editProduct.jpg" width="250"><br><sub>Der Editor hat zuklappbare Bereiche, zum Beispiel „Bestand“ (offen) und „Gruppe & Tags“ (rot, zugeklappt).</sub></p>

### Produktgruppen

Mehrere Produkte lassen sich zu einer Gruppe zusammenfassen.

Beispiel: Weizenmehl von REWE, Edeka und Kaufland gehört zur gemeinsamen Gruppe Mehl.

ShelfMate zählt den Bestand dieser Produkte zusammen und berücksichtigt ihn beim Mindestbestand.

Hat ein Produkt keine eigene Standard-Haltbarkeit, kann der Wert der Gruppe verwendet werden.

#### Gruppen automatisch finden und verwalten

- **Neues Produkt:** Legst du ein Produkt an, das zu einer vorhandenen Gruppe passt, kommt es automatisch hinein. Dafür vergleicht ShelfMate das erste Wort des Namens, ohne Marke. „Fuchs Zimt“ und „Zimt gemahlen“ passen also beide zur Gruppe Zimt. Gibt es mehrere passende Gruppen, wählt ShelfMate keine aus. Die Gruppe steht dann in der Meldung nach dem Speichern.
- **Vorschläge:** Unter „Aufgaben“ → „Gruppen“ findest du Vorschläge für Produkte, die noch in keiner Gruppe sind.
- **Mehrere auf einmal:** Unter „Aufgaben“ → „Gruppen“ → „Gruppe für mehrere setzen“ suchst und filterst du wie beim Mindestbestand, kreuzt Produkte an und trägst den Gruppennamen ein. Mit leerem Namen nimmst du sie aus der Gruppe.
- **Verwalten:** Unter „Aufgaben“ → „Gruppen“ → „Gruppen verwalten“ siehst du alle Gruppen. Du kannst sie umbenennen, Produkte hinzufügen oder entfernen und die Gruppe auflösen. Die Produkte bleiben dabei erhalten. Benennst du eine Gruppe wie eine andere, werden beide zusammengeführt.

### Nutri-Score

Der Nutri-Score lässt sich im Bereich Mehr über die farbigen Knöpfe A bis E auswählen.

Ein erneuter Tipp auf den ausgewählten Wert entfernt ihn wieder.

---

## Automatische Haltbarkeit und Funken-Symbol

ShelfMate kann Haltbarkeitswerte automatisch vorschlagen oder eintragen.

Dazu gehören:

- Standard-Haltbarkeit eines Produkts
- Haltbarkeit nach dem Öffnen
- Automatisch berechnete Haltbarkeitsdaten beim Einlagern

### Was bedeutet das Funken-Symbol?

Das kleine ✨ Funken-Symbol auf der Produktseite kennzeichnet automatisch übernommene Werte.

Es erscheint beispielsweise, wenn die Haltbarkeit aus der eingebauten Lebensmittelliste oder einer Produktgruppe stammt oder ein MHD automatisch berechnet wurde.

Selbst eingetragene Werte haben immer Vorrang.

Änderst du ein automatisch vorgeschlagenes Datum selbst, gilt es anschließend als manueller Wert. Das Symbol verschwindet, sobald keine automatischen Werte mehr vorhanden sind.

Das Symbol wird nur auf der Produktseite angezeigt, nicht in der Übersicht.

Ältere automatisch berechnete Daten kann ShelfMate beim erneuten Ausführen von Haltbarkeit automatisch eintragen wieder erkennen, wenn sie genau dem Einlagerungsdatum plus Standard-Haltbarkeit entsprechen.

### Wann wird die Haltbarkeit eingetragen?

Das legst du in den Adapter-Einstellungen fest.

| Einstellung | Verhalten |
| --- | --- |
| Immer | Die App schlägt beim Einlagern ein Datum vor. Scanner-Modus und Datenpunkte tragen es automatisch ein |
| Nur ohne App | Automatische Eintragung nur über Scanner-Modus und Datenpunkte |
| Nie | Keine automatische Eintragung und keine automatischen Vorschläge |

Bei Nie bleibt die Funktion Haltbarkeit automatisch eintragen weiterhin manuell nutzbar.

### Welche Werte werden verwendet?

Zusätzlich gibt es zwei Möglichkeiten:

**Alles mit Standard-Haltbarkeit**

Berücksichtigt eigene Werte am Produkt, Werte der Produktgruppe und die eingebaute Liste.

**Nur Trockenware aus der eingebauten Liste**

Verwendet ausschließlich die hinterlegten Standardwerte für typische Vorratsprodukte. Eigene Produkt- und Gruppenwerte werden dabei nicht automatisch eingetragen.

Die eingebaute Liste enthält beispielsweise Nudeln, Reis, Mehl, Konserven und Süßwaren.

Frische und gekühlte Produkte wie Milch, Fleisch, Wurst, Käse, Eier oder Joghurt erhalten bewusst keinen automatisch berechneten Standardwert.

Babynahrung im Gläschen (zum Beispiel Hipp oder Bebivita) bekommt 120 Tage und nach dem Öffnen nur 1 bis 2 Tage, weil geöffnete Gläschen schnell verderben.

Wichtig: Automatische Haltbarkeiten sind Richtwerte und kein tatsächliches Hersteller-MHD. Ein aufgedrucktes oder manuell eingetragenes Datum hat Vorrang. Auch durch das Öffnen einer Packung wird ein früheres Datum niemals verlängert.

### Haltbarkeitswerte verwalten

Unter Aufgaben → Haltbarkeit → Haltbarkeiten verwalten findest du alle Produkte mit eigenen Haltbarkeitswerten.

Dort kannst du Werte bearbeiten, einzeln über × entfernen oder über Alle eigenen Werte entfernen gesammelt löschen.

Änderungen werden direkt übernommen.

Mit der Suche oben findest du ein Produkt schnell. Die Suchleiste bleibt beim Scrollen oben, mit × löschst du den Text. Zu jedem Produkt stehen die Haltbarkeit und die Haltbarkeit nach dem Öffnen. Ein grauer Wert wurde von ShelfMate geschätzt, ein schwarzer Wert stammt von dir.

### Haltbarkeitsregeln

Unter Aufgaben → Haltbarkeit → Haltbarkeiten verwalten → Haltbarkeitsregeln änderst du, wie ShelfMate aus dem Produktnamen eine Haltbarkeit schätzt.

Eine Regel besteht aus Stichwörtern, der Haltbarkeit in Tagen und der Haltbarkeit nach dem Öffnen in Tagen. Enthält ein Produktname eines der Stichwörter, gilt die Regel.

- Mit + Regel legst du eine Regel an, mit Speichern übernimmst du deine Änderungen.
- Deine eigenen Regeln stehen oben. Sie gelten vor den Standardwerten.
- Darunter stehen die Standardwerte mit ihren Tagen. Tippe auf Bearbeiten, dann öffnet sich der Eintrag direkt dort mit Feldern für Stichwörter und Tage. Mit Abbrechen schließt du ihn, ohne etwas zu ändern.
- Beim Tippen der Stichwörter erscheinen Vorschläge. Sie kommen aus den Produkten in deinem Vorrat.
- Die Suche oben filtert Regeln und Standardwerte nach Stichwort.

Führe nach einer Änderung einmal „Haltbarkeit automatisch eintragen“ im Reiter Aufgaben aus, damit Produkte mit geschätzten Werten die neue Regel bekommen.

---

## Produktdaten aktualisieren

Produkte mit einem bekannten Barcode können ihre Informationen von Open Food Facts beziehen.

Im Produkteditor findest du ganz unten den Knopf Von Open Food Facts neu laden. Er sucht immer in der Quelle, aus der das Produkt stammt; bei Produkten ohne sichere Quelle heißt er Daten im Web aktualisieren und sucht im Web. Beim Scannen fragt ShelfMate nach Open Food Facts automatisch dm, erst danach Open Beauty Facts und die anderen Schwesterdatenbanken; Rossmann und die übrige Websuche startest du selbst. ShelfMate merkt sich, woher ein Produkt stammt, und „Tags & Nutri-Score neu einlesen" lädt Produkte aus dm wieder bei dm nach. Bei dm und Rossmann übernimmt ShelfMate zusätzlich die Kategorie des Shops als Schlagwörter und leitet daraus die Kategorie (Drogerie, Haushalt …) ab; bei Rossmann kommt sie aus dem Produktlink. Drogerie- und Haushaltsprodukte bekommen keine automatische Lebensmittel-Haltbarkeit. Die Bildersuche geht bei Produkten aus einer Datenbank ebenfalls nur dort, das Web wird nur für Produkte ohne sichere Quelle befragt. Bei Drogerie-, Tierbedarf- und Haushaltsprodukten heißt die Quelle Open Beauty Facts, Open Pet Food Facts oder Open Products Facts, und ShelfMate schreibt den passenden Namen dorthin.

Legst du ein Produkt selbst an (Aufgaben → Neues Produkt anlegen) und gibst oben den Barcode ein, erscheint der Knopf Produktdaten suchen. Er fragt alle Quellen wie beim Scannen, in der Reihenfolge aus den Adapter-Einstellungen (Open Food Facts und die Schwester-Datenbanken, dm, die Buchkataloge, die Apotheken-Shops), und geht erst zuletzt ins Web.

Kennt keine dieser Datenbanken einen Barcode, ist das Produkt neu und steht unter Aufgaben → Neue Produkte bearbeiten. Weil die Datenbanken dafür schon gefragt wurden, sucht der Knopf Im Web suchen im Editor dieses Produkts nur noch im Web. Er geht der Reihe nach vor und hört beim ersten sicheren Treffer auf: Zuerst fragt er den offiziellen MCP-Dienst von dm (kostenlos, ohne Schlüssel) nach Name, Marke und Bildern. Danach folgen die Barcode-Datenbanken ean-suche.net (kostenlos, höchstens 50 Abfragen pro Stunde, liefert auch das Bild der Produktseite), ean-search.org (die Webseite sperrt nach wenigen Abfragen). Zuletzt sucht er den Barcode im Web, so wie ich es von Hand tun würde: bei DuckDuckGo und Bing mit `ean "<Barcode>" <Land>`, wobei das Land aus der Vorsilbe des Barcodes folgt (400–440 ist Deutschland), danach nur mit der Nummer. Ein Treffer auf rossmann.de zählt, wenn seine Adresse mit dem Barcode endet, da Rossmann seine Seiten für Skripte sperrt; der Name kommt dann aus dem Suchergebnis. Seiten anderer Länder (zum Beispiel polnische Shops derselben Marke) ignoriert er. Kennen die Quellen nur den Namen, sucht er Bilder dazu in der Bildersuche von DuckDuckGo und Bing, hier nur Treffer, deren Titel mindestens zwei Wörter des Produktnamens enthält. Die Quelle steht in der Meldung, und die Angaben solltest du vor dem Speichern prüfen. Ein Treffer der Websuche zählt nur, wenn die Seite oder das Suchergebnis den Barcode wirklich zeigt; sonst bleibt das Produkt unverändert. Unter dem Knopf steht eine graue Zeile, welche Schritte gelaufen sind. Das läuft nie von selbst, nur auf Knopfdruck, und es wird nur der Barcode gesendet. Nur ein Bild suchst du mit Bilder suchen neben dem Bild: Das fragt zuerst die offenen Datenbanken und nur wenn dort nichts ist, das Web. Bei einem Produkt, dessen Daten nicht aus so einer Datenbank stammen, sucht Daten im Web aktualisieren ganz unten im Editor noch einmal und füllt die Felder (gespeichert wird erst mit Speichern). Findet eine Suche nichts, steht unter Technische Details ganz unten ein kurzes Protokoll, das du für einen Fehlerbericht kopieren kannst. Liegen mehrere neue Produkte unter Aufgaben → Neue Produkte bearbeiten, sucht Alle im Web suchen sie nacheinander, mit Fortschrittsanzeige. Danach zeigt eine Übersicht alle Treffer mit Name, Marke, Größe, Bild und Quelle. Haken bei falschen Treffern entfernen und Ausgewählte übernehmen tippen. Nur die angehakten Produkte werden gespeichert, die anderen bleiben unverändert in der Liste. In den Adapter-Einstellungen lässt sich die Websuche abschalten.

Dabei werden folgende Angaben aktualisiert:

- Name und Marke
- Packungsinhalt
- Produktbild
- Kategorie
- Nutri-Score
- Zusätzliche Tags

Bereits selbst angelegte Tags bleiben erhalten.

Die Änderungen werden erst mit Produkt speichern übernommen. Du kannst das Ergebnis also vorher prüfen und das Formular bei Bedarf ohne Speichern schließen.

Bei Produkten aus Open Food Facts ist der Barcode im Editor gesperrt.

---

## Einlagern, entnehmen und verschieben

So funktioniert eine normale Buchung:

1. Unten rechts in der Übersicht auf Scannen tippen und den Barcode mit der Kamera erfassen oder manuell eingeben.
2. Bei bekannten Produkten öffnet sich die Produktseite.
3. Unbekannte Barcodes werden über Open Food Facts gesucht, Bücher, Zeitschriften und Noten in den Buchkatalogen, Medikamente (PZN) bei Shop Apotheke. Die gefundenen Angaben können geprüft und gespeichert werden.
4. Einlagern, Entnehmen oder Verschieben auswählen.
5. Menge und Lagerort festlegen und die Buchung speichern.

Den Lagerort kannst du entweder aus der Liste auswählen oder direkt über seinen QR-Code scannen.

Alle Buchungen werden in der Historie gespeichert.

---

## Lagerorte anlegen

ShelfMate unterscheidet zwischen Lagerbereichen und Lagerorten.

Beispiel:

- Bereich: Speisekammer
- Lagerort: Regal 1

Unter Lagerorte kannst du beides anlegen und bearbeiten.

<p align="center"><img src="../images/locationEdit.jpg" width="250"><br><sub>Ein Lagerort mit seinem QR-Code-Text. Die Checkbox „Verbrauchswaren“ listet den Bestand dieses Lagerorts in einem Datenpunkt auf.</sub></p>

### Verbrauchswaren

Mit „Verbrauchswaren“ gibst du den Bestand eines Lagerorts als Datenpunkt aus. Das ist für Lagerorte gedacht, aus denen du dir regelmäßig etwas nimmst, zum Beispiel Kühlschrank, Vorratsschrank oder Gefrierschrank. So kann ein Skript, VIS oder eine Sprachausgabe sagen, was gerade im Kühlschrank liegt, was geöffnet ist und was bald abläuft.

Kreuze „Verbrauchswaren“ beim Bearbeiten des Lagerorts an. Der Bestand aller angekreuzten Lagerorte wird dann zusammengefasst und steht in zwei Datenpunkten unter `shelfmate.0.stats`:

| Datenpunkt | Beschreibung |
| --- | --- |
| `stats.consumables` | JSON-Liste mit Name, Marke, Menge, Einheit, Lagerorten, geöffneter Menge, nächstem MHD, Resttagen und `expiring` |
| `stats.consumablesText` | Eine Zeile pro Produkt, zum Beispiel `2 Stück Joghurt (1 geöffnet, MHD 2026-10-25)` |

Der Text zeigt geöffnete Menge und MHD nur, wenn etwas geöffnet ist oder bald abläuft. Das ist praktisch, um Rezepte zu planen oder für eigene Skripte.

### Gefrierorte

Kreuze beim Bearbeiten eines Lagerorts „Gefrierort“ an (Tiefkühltruhe, Gefrierfach). Was dort eingelagert wird, bekommt die Gefrier-Haltbarkeit statt der normalen, denn Gefrorenes hält deutlich länger.

- **Eigener Wert pro Produkt:** trage auf der Produktseite „Eingefroren in Tagen“ ein. Ohne Wert gilt der Standard aus den Adapter-Einstellungen (180 Tage; 0 schaltet das ab).
- **Umlagern ins Gefrierfach:** verschiebst du ein Produkt von einem normalen Lagerort in einen Gefrierort, wird das MHD neu auf heute plus Gefrier-Haltbarkeit gesetzt. Beim Zurücklegen bleibt das Datum.
- **Öffnen:** Wähle am Gefrierort „Beim Öffnen verschieben nach“ (zum Beispiel den Kühlschrank). Öffnest du eine Packung aus dem Gefrierfach, wandert sie automatisch dorthin. Das Datum richtet sich dann nach der Haltbarkeit nach dem Öffnen, und Rückgängig macht das Verschieben wieder rückgängig. Der Verlauf zeigt die Verschiebung (zum Beispiel „Truhe → Kühlschrank“), und „Öffnen rückgängig“ auf der Produktseite legt die Packung zurück ins Gefrierfach.
- **TK-Ware:** hake auf der Produktseite „TK-Produkt“ an, wenn du ein Produkt tiefgekühlt kaufst, zum Beispiel Pommes. Es behält seine normale Haltbarkeit, auch im Gefrierfach.
- **Aufschnitt vakuumiert und eingefroren:** der Barcode bleibt derselbe. Gib dem Produkt einen eigenen Gefrierwert und drucke auf der Produktseite das „Gefrier-EAN-Etikett“. Beim Tippen öffnet sich ein Fenster mit dem Datum „Eingefroren am“ (standardmäßig heute) und einer „Zweiten Zeile“. Bleibt sie leer, steht keine zweite Zeile auf dem Etikett. Steht dort ein Text, erscheint der Haken „Mit Linie zum Schreiben“ für eine Linie dahinter. Text und Haken lassen sich unter Einstellungen, Etiketten vorbelegen. Das gilt für beide Gefrier-Etiketten.

Das Datum wird nur automatisch eingetragen, wenn die automatische Haltbarkeit beim Einlagern aktiv ist; du kannst es jederzeit von Hand ändern.

### Standard-Lagerort für Kategorien

Im Lagerort steht unten „Standard für Kategorien“. Hake dort zum Beispiel „Bücher“ beim Bücherschrank an. Ein Produkt dieser Kategorie wird dann beim Einlagern an diesem Lagerort vorgeschlagen, und beim Scannen mit dem externen Scanner dorthin gebucht, wenn du keinen Lagerort angibst. Eine Kategorie gehört immer zu einem Lagerort; hakst du sie bei einem anderen an, wandert sie dorthin. Hat ein Produkt schon einen eigenen letzten Lagerort, gilt dieser.

Am externen Scanner reicht dann ein einziger Scan: Scanne den Barcode des Buchs und scanne danach nichts weiter. Nach der Wartezeit (Standard 10 Sekunden) bucht ShelfMate es in den Standard-Lagerort, und die Rückmeldung nennt ihn schon beim Scannen. Scannst du innerhalb der Zeit einen Lagerort, gilt dieser, und scannst du das Buch nochmal, entnimmst du es wie gewohnt. Startest du das Einräumen (Lagerort scannen, dann die Produkte), gilt der gescannte Lagerort und der Standard wird überschrieben. Das Einräumen in der App bucht ebenfalls an den gewählten Lagerort. Im Zählmodus gilt zuerst der letzte Lagerort des Produkts, dann der Standard der Kategorie.

### QR-Codes für Lagerorte

Jeder Lagerort bekommt einen eigenen Code.

Öffne den Lagerort und wähle das gewünschte Etikett:

- Nur QR-Code
- Großes Regal-Etikett
- Boxen-Etikett mit Inhalt

Alternativ kannst du Lagerort-Etiketten auch mit einem Code-128-Strichcode erstellen. Das ist besonders praktisch für Scanner ohne QR-Code-Unterstützung.

Die Codeart lässt sich unter Einstellungen → Etiketten auswählen.

### Etikettengröße

Die Größe der Etiketten legst du einmalig fest, beispielsweise auf 50 × 30 mm.

Für große Regal-Etiketten, Boxen-Etiketten und vollflächige Codes sind auch eigene Formate wie A6, A5 oder A4 möglich.

Welche Etiketten-Knöpfe in der App angezeigt werden, wählst du in den Instanz-Einstellungen im ioBroker-Admin unter „Etiketten-Knöpfe in der App“. Die Etikettengröße stellst du direkt in den App-Einstellungen ein.

Nach dem Erstellen kannst du das Etikett als Bild speichern oder direkt drucken.

---

## Produkte ohne Barcode

Auch Produkte ohne Herstellerbarcode lassen sich verwalten.

1. Produkt manuell anlegen.
2. Im Editor EAN erzeugen auswählen.
3. Den eigenen EAN-13-Code als Etikett drucken.
4. Etikett auf das Produkt oder den Behälter kleben.

Anschließend lässt sich das Produkt wie jedes andere scannen.

Zusätzlich kannst du ein eigenes Produktbild hochladen. ShelfMate verkleinert es automatisch.

---

### Eigene Produktdatenbank

Neben Open Food Facts kann ShelfMate eine eigene Datenbank nutzen. Sie wird beim Scannen oder Eingeben eines Barcodes zuerst gefragt, deine Namen, Gruppen und Haltbarkeiten gewinnen also.

Der Datenpunkt `ownDb.data` existiert immer. Trage dort deine Datenbank als JSON-Liste ein, zum Beispiel:

`[{"ean":"4006381333931","name":"Haferflocken","brand":"Demo","shelfLifeDays":365}]`

Produkte mit einem Barcode, den ShelfMate selbst erzeugt hat (EAN erzeugen), werden automatisch zu dieser Liste ergänzt. Werden Daten wiederhergestellt oder umgezogen, bekommt dasselbe Produkt wieder denselben Barcode. Einträge, die du selbst gemacht hast, bleiben unberührt.

In den Adapter-Einstellungen kannst du weitere Quellen angeben, alle nur lesend:

- ein Datenpunkt mit der Datenbank (JSON- oder CSV-Text)
- eine Datei auf dem System oder auf einem eingebundenen Netzlaufwerk
- die Netzwerk-Adresse einer Datei (http oder https), die nach der Aktualisierungszeit neu geladen wird

Verstanden werden eine JSON-Liste, ein JSON-Objekt mit den Barcodes als Schlüssel und CSV mit Kopfzeile; „Automatisch erkennen“ wählt das Richtige.

Heißen die Felder in deinen Daten anders, trägst du sie in der Tabelle „Feldnamen in deinen Daten“ ein, zum Beispiel das Feld „Name“ → `Krömpel`. Mit einem Punkt greifst du in verschachtelte Daten (`data.title`). Jedes Produktfeld lässt sich zuordnen: Barcode, Name, Marke, Packungsgröße, Einheit, Kategorie, Produktgruppe, Tags, Bild-URL, Mindestbestand und die Haltbarkeiten (normal, nach dem Öffnen, eingefroren). Außer dem Barcode ist nur der Name Pflicht. Der Datenpunkt `ownDb.data` verwendet immer die ShelfMate-Namen.

Unter „Nutzung der eigenen Datenbank“ wählst du:

| Einstellung | Verhalten |
| --- | --- |
| Eigene Datenbank zuerst, dann Internet | Eigene Daten gewinnen, Open Food Facts und das Web helfen nur, wenn nichts gefunden wird |
| Nur eigene Datenbank | Das Internet wird gar nicht gefragt |
| Nicht verwenden | Nur das Internet, wie bisher |

Ein Fund wird wie jedes andere Produkt in den Editor eingetragen, beim Einlagern oder Scannen direkt angelegt.

## Bücher, Zeitschriften, Noten und Medikamente

ShelfMate erkennt diese Produkte an der Nummer im Strichcode und sucht sie in den passenden Katalogen. Lebensmittel-Datenbanken kennen sie nicht.

### Bücher, Zeitschriften und Noten

- **Bücher:** Der Strichcode auf der Rückseite ist die ISBN-13 (beginnt mit 978 oder 979). Auch eine ISBN-10 oder eine ISBN mit Bindestrichen (`ISBN 3-16-148410-0`), die du eintippst oder scannst, wird erkannt.
- **Zeitschriften:** Der Strichcode beginnt mit 977, darin steckt die ISSN.
- **Noten:** Die ISMN beginnt mit 9790.

Gesucht wird bei Open Library, bei der Deutschen Nationalbibliothek (über lobid.org) und zuletzt bei Google Books. Bei deutschen Büchern (978-3) frage ich zuerst die Nationalbibliothek. Das Produkt bekommt die Kategorie „Bücher“, als Marke den Autor, als Packungsgröße die Seitenzahl (zum Beispiel „96 S.“) und, wenn vorhanden, das Cover als Bild. Noten tragen zusätzlich das Tag „Noten“, Zeitschriften das Tag „Zeitschrift“. Als Tags übernehme ich bekannte Genres wie „Kinderbuch“, „Krimi“ oder „Kochbuch“ aus den Themen des Katalogs, bei deutschen Büchern dazu bis zu drei Schlagwörter der Nationalbibliothek. Fehlen Cover oder Seitenzahl in einem Katalog, ergänzt ShelfMate sie aus einem anderen; hat keiner ein Bild, frage ich den Cover-Dienst der Nationalbibliothek und Open Library über die ISBN ab. Kleine Cover speichere ich direkt im Produkt, damit sie auch ohne Verbindung da sind. Findet keine Quelle das Buch, bleibt es als unvollständiges Produkt in der Liste Aufgaben → Neue Produkte bearbeiten.

Bei Produkten der Kategorie „Bücher“ blendet der Editor alles aus, was nur für Lebensmittel gilt: Haltbarkeit (MHD, Standard-Haltbarkeit, nach dem Öffnen, eingefroren), Bestandsart, Einheit und Nutri-Score. Ein Buch wird immer als Stück gezählt. Beim Einlagern fragt ShelfMate kein MHD ab, und ein MHD aus einem Data-Matrix-Code wird bei Büchern ignoriert. Auch Geöffnet- und Gefrier-Etiketten und „Verdorben“ beim Entnehmen entfallen. „Marke“ heißt hier „Autor / Verlag“, „Packungsinhalt“ heißt „Seiten“.

### Medikamente

Medikamente erkennst du an der Pharmazentralnummer (PZN). ShelfMate liest sie aus dem Strichcode der Packung (Code 39 oder die 13-stellige Nummer, die mit 4150 beginnt), aus der reinen PZN (8 Ziffern, auch mit `PZN-` davor) und aus dem Data-Matrix-Code der Packung.

Beim Scannen sucht ShelfMate die PZN automatisch bei Shop Apotheke und, wenn dort nichts steht, bei vitality-fit.de. Name, Marke, Packungsgröße und Bild werden übernommen, die Kategorie ist „Medikamente“. Shop Apotheke kennt auch gewöhnliche Barcodes: Findet keine andere Quelle ein Produkt, fragt ShelfMate auch dafür die Apotheken-Shops, zum Beispiel bei Nahrungsergänzungsmitteln oder Pflegeprodukten. Ein Treffer zählt dann nur, wenn die Produktseite den Barcode wirklich nennt; die Kategorie ist „Medikamente“, wenn die Seite ein Arzneimittel zeigt, sonst „Sonstiges“. Kennt kein Shop die Nummer, entsteht „Unbekanntes Produkt …“ in der Kategorie Medikamente, und du kannst es mit Im Web suchen oder von Hand ergänzen.

### Mindesthaltbarkeit aus dem Data-Matrix-Code

Der Data-Matrix-Code auf Medikamentenpackungen (PPN) enthält neben der PZN das Verfallsdatum und die Chargennummer. Auch GS1-Codes mit Verfallsdatum (Anwendungskennung 17) werden gelesen. ShelfMate bucht das Datum beim Einräumen in der App und im Scanner-Modus gleich als MHD mit. Steht beim Tag „00“, gilt der letzte Tag des Monats.

### Reihenfolge der Produktquellen

Wer viele Bücher scannt, will nicht bei jedem Scan zuerst die Lebensmittel-Datenbanken fragen. Deshalb gibt es in den Adapter-Einstellungen unter Produktsuche die Tabelle Reihenfolge der Produktquellen. Die Standardreihenfolge ist:

1. Lebensmittel (Open Food Facts)
2. Drogerie (Open Beauty Facts, dm)
3. Tierbedarf (Open Pet Food Facts)
4. Haushalt (Open Products Facts)
5. Medikamente und Apotheke (PZN und Barcode: Shop Apotheke, vitality-fit)
6. Bücher, Zeitschriften, Noten (Open Library, Deutsche Nationalbibliothek)

Ändere die Reihenfolge, indem du die Zeilen verschiebst oder die Quelle in einer Zeile änderst. Was oben steht, wird zuerst gefragt. Fehlende Quellen hängt ShelfMate hinten an. Die Apotheken-Shops fragt ShelfMate für jeden Barcode, bei Büchern gilt das nur für ISBN, ISSN und ISMN. Nach einer Änderung startest du den Adapter neu. Die Einstellung gilt für die App und den Scanner-Modus.

ShelfMate erkennt am Code, was es ist: Eine ISBN, ISSN oder ISMN fragt zuerst die Buchkataloge, eine PZN zuerst die Apotheken-Shops, und zwar unabhängig von der Tabelle. Kennt der Katalog den Artikel, ist die Suche damit beendet und es werden keine Lebensmittel-Datenbanken gefragt. Nur wenn er ihn nicht kennt, folgen die anderen Quellen. Alle anderen Barcodes folgen der Tabelle, dm sitzt direkt hinter der ersten Open-Facts-Datenbank.

Diese Kette gilt überall gleich: beim Scannen mit dem Handy, mit dem externen Scanner, beim Einräumen, beim Anlegen eines Produkts und beim Sammel-Import. Davor steht immer deine eigene Datenbank. Das Web wird nie allein durchsucht, sondern nur nach den Datenbanken und auf Knopfdruck: im Produkteditor mit „Produktdaten suchen“ und im Sammel-Import mit „Offene im Web suchen“. Die Textsuche im Web läuft mit strikter Jugendschutz-Einstellung (SafeSearch) bei DuckDuckGo, Bing und Mojeek.

## Mindestbestand und Einkaufsliste

Für jedes Produkt kannst du einen Mindestbestand festlegen.

Beispiel: Du möchtest immer mindestens zwei Packungen Nudeln im Vorrat haben.

Sobald der Bestand auf zwei Packungen oder weniger fällt, kann ShelfMate die Nudeln automatisch auf deine Einkaufsliste setzen.

Bei Produktgruppen werden die Bestände der zugehörigen Produkte gemeinsam berücksichtigt.

In der Übersicht zeigt ein Haken an, welche Produkte bereits auf der Einkaufsliste stehen. Durch Antippen kann der Eintrag wieder entfernt werden, sofern die entsprechenden Einstellungen aktiv sind.

Die Verbindung zur Einkaufsliste wird in den Adapter-Einstellungen eingerichtet.

### Obst und Gemüse von der Waage (PLU)

Loses Obst und Gemüse hat keinen Barcode, sondern nur eine Warennummer (PLU) mit vier Ziffern, zum Beispiel 4011 für gelbe Bananen. Bio-Ware hat eine 9 davor (94011). ShelfMate kennt die internationale Liste dieser Nummern (rund 1.500 Nummern, IFPS-Liste 2024, mit Name in allen Sprachen des Adapters). Ein Scan oder eine eingetippte Nummer legt das Produkt deshalb von selbst an. Die Kategorie ist immer „Lebensmittel“.

Etiketten von Waagen (zum Beispiel bei REWE) tragen die Nummer in einem Data-Matrix-Code. ShelfMate liest die Nummer daraus, auch mit Scanner oder Kamera. Preis und Gewicht vom Etikett nutze ich nicht.

Manche Nummern vergibt der Händler selbst und sie bedeuten nur „Bananen“. REWE druckt für 4238 zum Beispiel „Banane Bio“ aufs Etikett, im Code steckt aber nur die Nummer. Für einen eigenen Namen trägst du ihn im Datenpunkt `plu.data` ein:

```json
{ "4238": "Banane Bio", "4400": { "name": "Pfirsich", "packageSize": "500 g" } }
```

Deine Einträge gehen der eingebauten Liste vor. Du kannst die Felder der eigenen Produktdatenbank verwenden (`name`, `category`, `group`, `unit`, `shelfLifeDays`, ...). Ein Produkt wird nur einmal angelegt, danach wird es über die Nummer gefunden.

### Mindestbestand für mehrere Produkte setzen

Wenn viele Produkte denselben Mindestbestand bekommen sollen, zum Beispiel 1 für alle Gewürze, musst du nicht jedes Produkt einzeln öffnen.

1. Öffne die Seite „Aufgaben“ und tippe unter „Mindestbestand“ auf „Mindestbestand für mehrere setzen“.
2. Suche nach einem Stichwort, etwa „Gewürz“, oder wähle wie in der Übersicht einen Bereich, Lagerort oder eine Kategorie. Mit „Nicht gesetzt“ siehst du nur Produkte ohne Mindestbestand.
3. Kreuze die Produkte an oder tippe auf „Alle auswählen“, um alle angezeigten Produkte zu markieren.
4. Trage die Zahl ein und tippe auf „Setzen“. Mit 0 entfernst du den Mindestbestand wieder.

Die Auswahl bleibt erhalten, wenn du die Suche änderst. So kannst du Produkte aus mehreren Suchen sammeln und alle auf einmal setzen.

### Fehlende Menge schreiben

Mit der Option „Fehlende Menge auf die Liste schreiben“ (Bring! mit „Mengen addieren“ und Skript-Modus) schreibt ShelfMate auch, wie viele fehlen. Beispiel: Mindestbestand 5 bei Mehl.

- Der Bestand fällt auf 5: Die Liste bekommt `Mehl, 1`.
- Der Bestand fällt weiter auf 3: Es wird nur die Differenz ergänzt. Bei Bring! mit „Mengen addieren“ wird daraus `Mehl, 3`. Im Skript-Modus bekommt dein Skript `Mehl, 2` und addiert die Menge selbst.
- Der Bestand fällt von 8 direkt auf 3: Die Liste bekommt `Mehl, 2`.

---

## Mindesthaltbarkeit

ShelfMate unterstützt drei Modi.

| Modus | Beschreibung |
| --- | --- |
| Aus | Keine MHD-Verwaltung |
| Pro Produkt | Ein gemeinsames MHD für das Produkt |
| Pro Einlagerung | Jede Einlagerung kann ein eigenes MHD haben |

### MHD pro Einlagerung

Beim Einlagern kann jeder Packung ein eigenes Datum zugewiesen werden.

Mehrere Haltbarkeitsdaten werden pro Produkt und Lagerort getrennt gespeichert.

Beim Entnehmen oder Verschieben wird zuerst der Bestand mit dem ältesten MHD berücksichtigt.

Fehlt ein Datum, kann ShelfMate anhand der Standard-Haltbarkeit automatisch eines berechnen. Dafür wird das Einlagerungsdatum aus der Historie verwendet.

### Packung öffnen

Mit Öffnen kannst du eine einzelne Packung als geöffnet markieren.

ShelfMate führt diese Packung anschließend separat und berücksichtigt sie bei der Entnahme zuerst.

Ist eine Haltbarkeit nach dem Öffnen hinterlegt, wird daraus ein neues Datum berechnet. Ein früheres vorhandenes MHD bleibt bestehen.

Mit Öffnen rückgängig kannst du den Vorgang zurücksetzen.

### Verdorbene Produkte

Beim Entnehmen kannst du zwischen Verbraucht und Verdorben unterscheiden.

Verdorbene Produkte zählen nicht zum normalen Verbrauch. In der Historie werden sie für 30 Tage zusammengefasst.

### Buchungen rückgängig machen

Über die Historie kannst du die letzte Buchung rückgängig machen.

Im Scanner-Modus steht dafür der Steuer-Code `SM:UNDO` zur Verfügung.

Dort gilt die Funktion nicht für Verschiebungen und Inventuren.

<p align="center"><img src="../images/history.jpg" width="250"><br><sub>Der Verlauf mit dem Knopf, der die letzte Buchung rückgängig macht.</sub></p>

### MHD nachträglich ändern

Im Modus Pro Einlagerung zeigt MHD bearbeiten alle Packungen einzeln an – auch geöffnete.

Du kannst ein Datum manuell eingeben oder die Schnellwahl verwenden:

- +1 Tag
- +3 Tage
- +5 Tage
- +10 Tage
- Kein Datum

Mit Speichern werden alle Änderungen übernommen. Die Anpassungen erscheinen in der Historie und lassen sich rückgängig machen.

Im Scanner-Modus kannst du mit `SM:DATE:<Tage>` und anschließendem Produktscan ein neues MHD für den gesamten ungeöffneten Bestand setzen.

`SM:DATE:0` entfernt das Datum.

### Datum schnell eingeben

ShelfMate versteht neben normalen Datumsangaben auch Kurzformen.

| Eingabe | Bedeutung |
| --- | --- |
| +3d | In 3 Tagen |
| +2w | In 2 Wochen |
| +1m | In einem Monat |
| +1y | In einem Jahr |
| 12/26 | Ende Dezember 2026 |
| 2412 | Nächster 24. Dezember |
| 24.12. | Nächster 24. Dezember |
| 24.12.26 | 24. Dezember 2026 |
| x | Kein Datum |

Unter dem Eingabefeld erscheint eine Vorschau des erkannten Datums.

Mit × im Feld leerst du es, die Tastatur schließt sich dabei. Hat das Produkt schon Daten im Bestand, erscheinen sie als Knöpfe unter dem Feld, sodass du eines mit einem Tipp übernimmst. Wenn du mehrere Packungen gleichzeitig bearbeitest, kopiert „wie oben“ das Datum der Zeile darüber. Nach „Datum setzen“ ist das Feld wieder leer.

Zusätzlich gibt es Schnellwahl-Knöpfe für +1 bis +14 Tage, +3 Wochen, +1 Monat, +3 Monate, +6 Monate und +1 Jahr.

### Ablaufwarnungen

Bald ablaufende und abgelaufene Produkte werden in der App gekennzeichnet, beispielsweise mit:

- „Läuft in 3 Tagen ab“
- „Abgelaufen“

Die Informationen stehen außerdem in den Datenpunkten `stats.expiring*` bereit.

Unter Datumsformat kannst du zwischen 31.10.2026, 31/10/2026 und 2026-10-31 wählen.

---

## Einkaufslisten-Modi

ShelfMate unterstützt vier Möglichkeiten, Produkte auf eine Einkaufsliste zu setzen.

### Aus

Es werden keine Produkte automatisch an eine Einkaufsliste übertragen.

### Script

ShelfMate schreibt den Artikelnamen mit `ack=false` in einen frei wählbaren Datenpunkt.

Optional kannst du zusätzlich einen Datenpunkt mit der aktuellen Einkaufsliste angeben. Erwartet wird ein JSON-Array mit Objekten, die jeweils einen `name` enthalten. So muss der Inhalt aussehen:

```json
[
  { "name": "Mehl" },
  { "name": "Milch" },
  { "name": "Feta" }
]
```

Damit erkennt ShelfMate bereits vorhandene Produkte und vermeidet doppelte Einträge.

Die Objekte dürfen weitere Felder enthalten, zum Beispiel eine Menge oder eine Beschreibung. ShelfMate liest nur den `name` und ignoriert den Rest.

Ist „Fehlende Menge schreiben“ aktiv, schreibt ShelfMate statt des reinen Namens den Text `Name, Menge` in den Datenpunkt, zum Beispiel `Milch, 2`. Dein Script trennt den Text am Komma und rechnet die Mengen selbst zusammen, denn ShelfMate prüft in diesem Fall nicht auf doppelte Einträge.

Alternativ liest dein Script den Datenpunkt `shopping.lastItem`. Darin steht der zuletzt hinzugefügte Artikel als JSON, ohne dass du Text trennen musst:

```json
{ "name": "Mehl", "quantity": 500, "unit": "g", "text": "500 g" }
```

`quantity` ist eine Zahl oder `null`, `unit` ist leer, wenn keine Einheit dabei war. Der Datenpunkt wird nur im Script-Modus gefüllt.

Bei einem Angebot aus dem Einkaufswagen steht in `shopping.lastItem` mehr, dasselbe wie bei Bring!: `note` (die ganze Notiz, z. B. `gemischt · REWE 2,49 €`), `labels` (`discounted`, `urgent`), `offers` (Markt, Produkt, Preis, Zeitraum) und `image` (Link zum Bild, wenn „Angebotsbild mitgeben“ an ist). Mit „Notiz an das Skript mitschicken“ lautet der Text im Hinzufügen-Datenpunkt `Name, Notiz`. Den Rest macht dein Script.

Für das Entfernen von Artikeln lässt sich ein weiterer Datenpunkt festlegen. Auch dort wird der Artikelname mit `ack=false` geschrieben.

Erst mit diesem Datenpunkt funktionieren das Entfernen über den Haken in der App und die automatische Entfernung nach dem Auffüllen.

### Bring!

ShelfMate meldet sich direkt bei Bring! an, einen Bring!-Adapter brauchst du nicht. Du trägst in den Einstellungen deine Bring!-E-Mail und dein Bring!-Passwort ein (das Passwort wird verschlüsselt gespeichert) und optional den Namen der Liste. Ohne Listenname wird die erste Liste des Kontos genommen. Wer sich bei Bring! mit Google oder Apple anmeldet, braucht dafür ein eigenes Bring!-Passwort.

ShelfMate liest die Liste regelmäßig und trägt neue Produkte direkt ein. Abhaken und Entfernen in der App funktionieren ebenfalls.

Zwei Häkchen bestimmen, was ShelfMate dabei macht:

- **Mengen addieren:** Steht ein Artikel schon auf der Liste, ergänzt ShelfMate Menge oder Zusatz in der Notiz. Ist das Häkchen aus, kommt ein Artikel nur einmal auf die Liste, mit der Notiz, mit der er gekommen ist.
- **Angebotsbild auf die Bring!-Liste übernehmen:** Das Bild des Angebots geht direkt an Bring!. Ein Ordner ist dafür nicht nötig.

Beispiele für „Mengen addieren“:

- `Mehl` → `Mehl, 2` → `Mehl, 3`
- `Feta, 200g` und danach `Feta, Kräuter` ergeben **einen** Eintrag: `Feta, Kräuter, 200g`. Du siehst also: ein Feta mit 200 g und ein Feta als Kräutervariante
- Kommt noch ein `Feta, Kräuter` dazu, steht dort `Feta, Kräuter 2, 200g`

Bereits vorhandene Artikel werden also nicht einfach übersprungen. Stattdessen erhöht ShelfMate die Menge oder ergänzt den Zusatz. Das ist besonders bei der Zutaten-Prüfung hilfreich.

### Datenpunkt shopping.addItem

Über `shopping.addItem` kannst du unabhängig von der App Produkte auf die Einkaufsliste setzen.

Dabei wird immer der aktuell eingestellte Einkaufslisten-Modus verwendet.

### Produkte automatisch entfernen

Bei Bring! und Script mit eingerichtetem Entfernen-Datenpunkt stehen zwei unabhängige Optionen zur Verfügung:

**Von der Liste nehmen, wenn wieder aufgefüllt**

Sobald der Bestand wieder über den Mindestbestand steigt, wird das Produkt von der Einkaufsliste entfernt.

Standardmäßig ausgeschaltet.

**Von der Liste nehmen, wenn der Haken entfernt wird**

Ein Tipp auf den Haken in der App entfernt das Produkt auch von der verbundenen Einkaufsliste.

Ist die Funktion deaktiviert, verschwindet nur die Markierung in ShelfMate.

Standardmäßig eingeschaltet.

Entfernt werden nur Artikel, die tatsächlich auf der Liste stehen. Bei Bring! wird der Artikel direkt von der Liste genommen.

---

## Zutaten prüfen

ShelfMate kann eine Zutatenliste mit deinem aktuellen Vorrat vergleichen.

Die Rezepte selbst werden nicht in ShelfMate gespeichert. Stattdessen übergibst du eine Zutatenliste, beispielsweise aus einer Rezept-App.

### Zutaten übergeben

Schreibe die Zutaten in den Datenpunkt `check.request` mit `ack=false`.

Möglich sind:

- Eine Zutat pro Zeile
- Zutaten mit Semikolon getrennt
- Ein JSON-Array aus Texten
- Ein JSON-Array aus Objekten mit name, amount und unit

Beispiele:

```
Zwiebeln, rot, 1
Cherrytomaten, bunt, 500g
Salz, 0.5 tl
Basilikum
```

Auch diese Schreibweisen werden erkannt:

```
380g Linguine
2EL Olivenöl
Mehl 200g
```

Unterstützte Mengeneinheiten sind kg, g, l, ml, cl und Stück.

Angaben wie EL oder TL werden nur auf Vorhandensein geprüft.

Gleiche Zutaten werden zusammengerechnet.

### So funktioniert der Abgleich

ShelfMate sucht zuerst über den Produktnamen, dann über die Gruppe und zuletzt nach dem letzten Wort im Namen. Das letzte Wort sagt, was ein Produkt ist: „Kartoffel Rösti“ ist ein Rösti und zählt nicht als Kartoffeln. Zahlen, Mengen und „Fett“ am Ende werden dabei übersprungen, „H-Milch 3,5 % Fett“ zählt also als Milch. Namen mit „mit“, „und“, „in“ oder „&“ (zum Beispiel „Reis mit Karotten“) sind Gerichte und werden nie über ein einzelnes Wort gefunden, nur über den ganzen Namen oder die Gruppe. Der erste Treffer zählt. Tags werden beim Abgleich nicht verwendet, weil sie oft zu breit sind (zum Beispiel „Frischkäse“ an jedem Frischkäse).

Dabei werden ganze Wörter verglichen.

Beispiel: Cherrytomaten wird nicht automatisch als Tomaten erkannt. Gib dem Produkt dafür die Gruppe „Cherrytomaten“. Das Gleiche gilt für Vanillezucker und Vanillinzucker: Beide Produkte bekommen die Gruppe „Vanillezucker“.

Bei Produkten mit Gewicht oder Volumen wird der tatsächliche Bestand berücksichtigt.

Beispiel: 500 g Mehl vorhanden, 200 g benötigt – die Zutat ist verfügbar.

Packungsgrößen wie 1 kg werden entsprechend umgerechnet.

Bei Zutaten ohne Mengenangabe reicht ein positiver Bestand.

Unbekannte Zutaten gelten als fehlend. Dadurch können auch andere Einkaufsartikel übernommen werden.

### Ergebnis

Nach jeder Prüfung stehen folgende Datenpunkte bereit:

| Datenpunkt | Inhalt |
| --- | --- |
| `check.result` | Ergebnis für jede einzelne Zutat als JSON |
| `check.available` | Vorhandene Zutaten |
| `check.missing` | Fehlende Zutaten |
| `check.allAvailable` | true, wenn alles vorhanden ist |

Die Listen enthalten die ursprünglichen Zutatenzeilen, jeweils eine pro Zeile.

Mit `check.addMissing` kannst du die fehlenden Zutaten auf die Einkaufsliste setzen.

Alternativ aktivierst du in den Adapter-Einstellungen Fehlende Zutaten auf die Einkaufsliste setzen. Dann erfolgt die Übertragung automatisch nach jeder Prüfung.

Bring! mit „Mengen addieren“ berücksichtigt dabei auch Mengen und Zusätze, während der Skript-Modus nur den Artikelnamen überträgt.

Um die Prüfung im Blick zu behalten, aktivierst du „Nicht eingetragene Zutaten melden“. Nach jeder Prüfung bekommst du dann über deinen Benachrichtigungs-Adapter eine Nachricht, zum Beispiel:

`Nicht auf die Einkaufsliste gesetzt, weil vorhanden:` und darunter Zeilen wie `- Kartoffeln: Kartoffeln Rewe`

Jede Zeile zeigt die Zutat und die Produkte, die dafür gezählt wurden, sodass du eine falsche Zuordnung sofort erkennst. Dafür brauchst du einen Benachrichtigungs-Adapter in den Einstellungen; die Option arbeitet zusammen mit „Fehlende Zutaten auf die Einkaufsliste setzen“.

### Mindestbestand berücksichtigen

ShelfMate kann beim Zutatenabgleich auch den gewünschten Mindestbestand einrechnen.

Beispiel:

- Vorrat: 2 kg Zucker
- Mindestbestand: 1 kg
- Benötigt: 3 kg Zucker

Auf der Einkaufsliste landen 2 kg Zucker, damit nach dem Kochen der Mindestbestand erhalten bleibt.

Nach jeder Prüfung wird `check.request` automatisch geleert.

---

## Ein ganzes Regal einräumen

Über Lagerorte → Einräumen kannst du mehrere Produkte nacheinander erfassen und gemeinsam einlagern.

1. Lagerort per QR-Code scannen oder aus der Liste auswählen.
2. Produkte nacheinander scannen, mit Kamera, externem Scanner oder durch Eingabe der EAN.
3. Jeder Scan erhöht die Menge um 1.
4. Mengen bei Bedarf in der Liste korrigieren.
5. Zum Abschließen denselben Lagerort-Code erneut scannen oder Einlagern auswählen.

Alle erfassten Produkte werden gemeinsam eingebucht.

Bei Produkten nach Gewicht oder Volumen zählt jeder Scan als ganze Packung. Dafür muss die Packungsgröße in g oder ml hinterlegt sein.

### Unbekannte Produkte

Ist ein Barcode noch nicht bekannt, fragt ShelfMate die Produktdaten bei Open Food Facts ab und legt das Produkt an. Bücher, Zeitschriften und Noten sucht es in den Buchkatalogen, Medikamente über die PZN in der Apotheke; ein Verfallsdatum im Data-Matrix-Code einer Packung wird als MHD mitgebucht (siehe [Bücher, Zeitschriften, Noten und Medikamente](#bücher-zeitschriften-noten-und-medikamente)).

Wird dort nichts gefunden, erstellt ShelfMate vorläufig einen Eintrag wie:

```
Unbekanntes Produkt 1234567890123
```

Das Produkt wird trotzdem mitgezählt.

In den Einstellungen erscheint anschließend der Hinweis Neue Produkte bearbeiten, bis der Eintrag ergänzt und gespeichert wurde.

---

## Inventur durchführen

Mit der Inventur kannst du überprüfen, ob der gespeicherte Bestand mit dem tatsächlichen Vorrat übereinstimmt.

Es gibt zwei Varianten: Scannen und Liste.

### Inventur per Scan

1. Unter Lagerorte → Inventur die Variante Scannen auswählen.
2. QR-Code des Lagerorts scannen.
3. Alle vorhandenen Produkte nacheinander scannen.
4. Jeder Scan zählt ein Stück. Derselbe Barcode kann mehrfach gescannt werden.
5. Zum Abschluss denselben Lagerort-QR erneut scannen.

ShelfMate gleicht die gezählten Mengen mit dem gespeicherten Bestand ab und zeigt eine Zusammenfassung.

Abweichungen werden mit Soll- und Istmenge angezeigt.

Nicht gescannte Produkte werden mit Bestand 0 gezählt.

Anschließend kannst du mit dem nächsten Lagerort weitermachen. Ein neuer Lagerort wird erst angenommen, wenn der vorherige abgeschlossen ist.

In der Übersicht siehst du, welche Lagerorte bereits geprüft wurden und welche noch offen sind.

### Inventur über die Liste

Alternativ kannst du die vorhandenen Produkte direkt in einer Liste prüfen.

- Tatsächliche Menge eingeben
- Mit ✓ bestätigen, wenn der Bestand stimmt

Bestandskorrekturen werden in der Historie als Inventur gespeichert.

Eine regelmäßige Inventur-Erinnerung lässt sich in den Adapter-Einstellungen aktivieren.

---

<p align="center"><img src="../images/inventory.jpg" width="250"><br><sub>Inventur: Lagerort wählen und die Produkte in einer Liste oder per Scan prüfen.</sub></p>

## Scanner-Modus ohne App

ShelfMate unterstützt das Ein- und Auslagern über einen externen Barcode-Scanner, ohne dass die Web-App geöffnet sein muss.

Der Scanner-Modus wird über `scanner.active` aktiviert.

Scans können über `scanner.input` mit `ack=false` übergeben oder von einem direkt am ioBroker-Host angeschlossenen Scanner empfangen werden.

### Scanabläufe

| Scanfolge | Aktion |
| --- | --- |
| Produkt → Lagerort | 1 Stück einlagern |
| Produkt → Produkt | 1 Stück entnehmen |
| Produkt → Produkt → Lagerort | 1 Stück aus einem bestimmten Lagerort entnehmen |
| Lagerort | Einräum-Modus starten |
| Lagerort erneut | Einräum-Modus beenden |
| Anderer Lagerort | Im Einräum-Modus den Lagerort wechseln |

Wird beim Entnehmen kein Lagerort angegeben, wählt ShelfMate den Bestand mit dem kürzesten MHD.

Ist kein MHD vorhanden, wird der Lagerort mit der größten Menge verwendet.

### Mehrfach scannen

Ein Scan wartet auf einen Lagerort und lagert immer ein. Ab zwei Scans desselben Produkts hintereinander führt ShelfMate eine Aktion aus, die du selbst festlegst. Ohne Zeile für zwei Scans entnehmen zwei Scans.

Die Aktionen stellst du in den Adapter-Einstellungen unter „Aktionen bei mehrfachem Scannen“ ein. Pro Anzahl gibt es eine Zeile, jede Anzahl von 2 bis 20 kann einmal vergeben werden.

| Aktion | Wirkung |
| --- | --- |
| Entnehmen | Ein Stück mit dem nächsten MHD wird entnommen, wie bei zwei Scans ohne Regel. Ein anschließend gescannter Lagerort gilt stattdessen. |
| Am letzten bekannten Lagerort einlagern | Ein Stück kommt dorthin zurück, wo das Produkt zuletzt eingelagert wurde. Ein anschließend gescannter Lagerort gilt stattdessen. |
| Mehrere am letzten Lagerort einlagern | Wie oben, aber mit der Menge aus dem Feld „Wert“. Ist es leer, zählt die Anzahl der Scans. |
| Als leer markieren | Der gesamte Bestand wird auf 0 gesetzt. Bei Mindestbestand landet das Produkt auf der Einkaufsliste. |
| Geöffnet / geschlossen umschalten | Markiert eine Packung als geöffnet, wie `SM:OPEN`, nur ohne Steuer-Code. Gibt es schon eine geöffnete Packung, schließt derselbe Scan sie wieder. |
| Auf die Einkaufsliste setzen | Das Produkt wird vorgemerkt. Das Feld „Wert“ kann eine Menge enthalten. |
| Von der Einkaufsliste entfernen | Das Produkt wird von der Liste genommen. |

Voreingestellt sind zweimal scannen = entnehmen, dreimal scannen = am letzten Lagerort einlagern, viermal = als leer markieren und fünfmal = auf die Einkaufsliste setzen. Einmal scannen bleibt unverändert, zweimal scannen entnimmt, solange du keine Zeile für zwei anlegst. Beispiel: Zeile 2 = „Geöffnet / geschlossen umschalten“ und Zeile 3 = „Entnehmen“ ergeben zweimal scannen = Packung öffnen und dreimal scannen = ein Stück entnehmen.

Ab dem ersten Scan mit Regel (bei einer Zeile für zwei ab dem zweiten Scan) muss jeder Scan innerhalb der Zeit zwischen wiederholten Scans folgen (Standard 3 Sekunden). Wird es länger, beginnt das Zählen von vorn und die bisherigen Scans werden als Entnahme gebucht.

Jede ausgelöste Aktion steht im Log und im Datenpunkt `scanner.lastAction` mit der Anzahl der Scans, zum Beispiel `3x: Nudeln ×1 eingelagert in Vorratsregal`. Darüber kannst du eine Sprachausgabe oder eine Benachrichtigung auslösen. Die Buchungen erscheinen außerdem im Verlauf.

### Unbekannte Produkte im Scanner-Modus

Ist ein gescannter Barcode noch nicht bekannt, legt ShelfMate das Produkt selbst an, bevor es gebucht wird. Die Daten (Name, Marke, Kategorie und Tags) kommen von Open Food Facts, auch aus den Datenbanken für Kosmetik und Tiernahrung. Bücher, Zeitschriften und Noten kommen aus den Buchkatalogen, Medikamente (PZN) aus der Apotheke. Danach wird der Scan wie gewohnt gebucht.

Wird nichts gefunden, legt ShelfMate das Produkt als unvollständig mit einem Namen wie `Neues Produkt 1234567890123` an und bucht es trotzdem. Das Scanner-Ergebnis weist darauf hin. Unter Aufgaben → Neue Produkte bearbeiten kannst du diese Einträge später ergänzen.

### Scanner mit Speicher

Manche Scanner merken sich Scans außerhalb der Reichweite und senden sie später alle auf einmal. ShelfMate trennt einen solchen Schwung in einzelne Scans und verarbeitet sie in der gescannten Reihenfolge. Auch eine Abfolge wie Lagerort → Produkte → Lagerort (Einräum-Modus) funktioniert. Dauert die Abfrage vieler unbekannter Produkte länger als die Wartezeit zwischen zwei Scans, die Wartezeit erhöhen.

### Zähl-Modus (Scans = Menge)

Wer gar keinen Lagerort scannen möchte, wählt in den Adapter-Einstellungen als Scanner-Modus „Scans = Menge“.

- Jeder Scan eines Produkts lagert ein Stück an dem Lagerort ein, an dem das Produkt zuletzt eingelagert wurde. Drei Scans sind drei Stück.
- Produkte, die noch nie eingelagert wurden, nehmen den Standard-Lagerort aus den Einstellungen, bei nur einem Lagerort diesen. Bei mehreren Lagerorten ohne Standard-Lagerort wird der Scan abgelehnt und das Ergebnis sagt es.
- `SM:QTY:5` vor einem Scan lagert gleich fünf Stück ein.
- Zum Entnehmen `SM:OUT` scannen. Jedes danach gescannte Produkt wird entnommen. Zum Beenden `SM:OUT` nochmal scannen oder fünf Minuten warten.
- Ein zuerst gescannter Lagerort lagert weiterhin an diesem Lagerort ein, wie im Einräum-Modus.

`SM:OUT` funktioniert auch im Standard-Modus.

### Einräum-Modus

Scanne zuerst den Lagerort-Code.

Anschließend kannst du beliebig viele Produkte scannen. Jeder Produktscan bucht sofort ein Stück in den ausgewählten Lagerort ein.

Zum Beenden denselben Lagerort-Code erneut scannen.

Ein anderer Lagerort-Code wechselt direkt den Lagerort.

Nach fünf Minuten ohne Scan endet der Modus automatisch.

### MHD beim Einräumen

Mehrere Produkte mit demselben Datum musst du nicht einzeln eintragen.

1. Lagerort-Code scannen, das startet den Einräum-Modus.
2. `SM:DATE:7` scannen, das bedeutet „heute plus 7 Tage“.
3. Alle Produkte scannen. Jedes wird eingelagert und bekommt das Datum gleich dazu. Für mehrere gleiche Packungen vorher `SM:QTY:3` scannen.
4. Für ein anderes Datum den nächsten `SM:DATE:…`-Code scannen. `SM:DATE:0` schaltet das Datum aus.
5. Zum Schluss den Lagerort erneut scannen.

Ist das Datum eines anderen Produkts richtig, scanne `SM:COPY` und dann dieses Produkt. Die folgenden Produkte im Einräum-Modus bekommen sein Datum. Außerhalb des Einräum-Modus bekommt das nächste gescannte Produkt das Datum auf seinen vorhandenen Bestand.

Ohne Einräum-Modus gilt weiterhin: `SM:DATE:7`, dann das Produkt, setzt das Datum für den Bestand, der schon im Lager liegt.

### Ohne MHD: mehrere Produkte auf einmal

Hake bei einem Lagerort „MHD beim Einlagern erfassen“ an, zum Beispiel beim Kühlschrank. Dann erscheinen die Produkte dieses Lagerorts, die noch kein Datum haben, im Reiter Aufgaben und als Filter „Ohne MHD“ in der Übersicht. Ein von ShelfMate geschätztes Datum (Funken-Symbol) zählt dabei als fehlend, bis du es bestätigst.

Gib ein Datum ein (zum Beispiel `0511` oder `+7d`), hake die Produkte an, für die es gilt, und tippe auf „Datum setzen“. Produkte in anderen Lagerorten, zum Beispiel Nudeln im Vorratsregal, erscheinen dort nicht.

### Steuer-Codes

Für weitere Aktionen gibt es spezielle Codes:

| Code | Funktion |
| --- | --- |
| `SM:UNDO` | Letzte unterstützte Buchung rückgängig machen |
| `SM:SPOIL` | Nächstes Produkt als verdorben entnehmen |
| `SM:OPEN` | Nächstes Produkt als geöffnet markieren |
| `SM:OUT` | Jedes folgende Produkt entnehmen, bis der Code nochmal gescannt wird |
| `SM:DATE:<Tage>` | MHD für den ungeöffneten Bestand setzen |
| `SM:DATE:0` | MHD entfernen |
| `SM:COPY` | MHD eines Produkts übernehmen |
| `SM:QTY:5` | Nächste Buchung mit Menge 5 durchführen |
| `SM:CANCEL` | Wartenden Scan abbrechen |

Die Steuer-Codes lassen sich über die Einstellungen als PDF drucken.

### Code-Bibliothek

Unter Einstellungen → Scanner → Code-Bibliothek verwaltest du deine eigenen Codes.

- Scanne einen Code oder gib seinen Inhalt von Hand ein, vergib einen Namen und speichere ihn.
- Einen gespeicherten Code druckst du als Etikett.
- Die Standard-Steuer-Codes aus der Tabelle oben stehen unter deinen eigenen Codes. Sie lassen sich nicht löschen.
- Ein Kästchen an jedem Code bestimmt, ob er ins Steuer-Code-PDF kommt.

Ist kein Code angehakt, lässt sich das PDF nicht erstellen und die App weist darauf hin.

<p align="center"><img src="../images/controlCodes.jpg" width="250"><br><sub>In den Einstellungen liegen die Steuer-Codes für den Scanner als PDF.</sub></p>

### Zeit zwischen zwei Scans

Unter den Adapter-Einstellungen kannst du festlegen, wie lange ShelfMate auf den nächsten Code wartet.

Möglich sind 3 bis 120 Sekunden.

Standard: 10 Sekunden.

Für mehrfaches Scannen (ab dem dritten Scan, mit einer Zeile für zwei ab dem zweiten) gibt es eine eigene kurze Zeit zwischen wiederholten Scans, Standard 3 Sekunden.

### Externen Funk-Scanner anschließen

Vorgesehen ist beispielsweise der Tera HW0009 mit 2,4-GHz-Dongle.

1. Den Scanner in den Kopplungsmodus bringen und über 2,4 GHz mit dem Dongle koppeln, wie in der Anleitung des Herstellers beschrieben.
2. Den USB-Dongle am ioBroker-Rechner anschließen. Läuft ioBroker in einer virtuellen Maschine, das USB-Gerät an die VM durchreichen. Wie das geht, hängt von der Virtualisierungssoftware ab.
3. Tastaturlayout des Scanners auf US oder Deutsch und Code-Ende auf Enter einstellen. In den ShelfMate-Adapter-Einstellungen dasselbe Layout wählen (Tastaturlayout des Scanners). Scanner und Einstellung müssen übereinstimmen.
4. ioBroker das Recht geben, das Eingabegerät zu lesen (siehe unten), und ioBroker neu starten. Das Recht gilt erst nach dem Neustart.
5. In den ShelfMate-Adapter-Einstellungen das Scanner-Gerät auswählen.
6. Den Scanner-Modus über `scanner.active` aktivieren.

Der Scanner wird als USB-Tastatur erkannt. Ein zusätzlicher Treiber ist normalerweise nicht nötig.

Damit ioBroker auf das Eingabegerät zugreifen kann, muss der Benutzer die passenden Rechte haben:

```
sudo adduser iobroker input
```

Danach startest du ioBroker selbst neu, nicht nur die Instanz. Das neue Recht gilt erst danach.

Soll der Scanner Umlaute und ß lesen (zum Beispiel in Lagerortnamen), stellst du am Scanner das deutsche Tastaturlayout ein (beim Tera HW0009 der Code „Deutschland") und in den ShelfMate-Einstellungen „Tastaturlayout des Scanners" auf Deutsch. Beides muss übereinstimmen.

Falls der Scanner mit einem Präfix oder Suffix arbeitet, müssen die entsprechenden Einstellungen in ShelfMate übereinstimmen.

Jeder erkannte Code wird in `scanner.lastCode` gespeichert. Das Ergebnis steht in `scanner.result`.

### Scanner per Bluetooth anschließen

Wenn der Scanner weit weg vom ioBroker-Rechner stehen soll (zum Beispiel in der Küche), koppelst du ihn direkt per Bluetooth. Die Ladestation dient dann nur zum Laden.

1. Am Scanner die Codes „Bluetooth HID" und danach „Koppelung" scannen (Handbuch des Tera HW0009, Seite 4).
2. Auf dem ioBroker-Rechner `bluetoothctl` starten und nacheinander `scan on`, `pair <Adresse>`, `trust <Adresse>` und `connect <Adresse>` eingeben. Der Scanner heißt „BarCode Scanner HID".
3. In den ShelfMate-Einstellungen das Gerät mit dem Zusatz „(Bluetooth)" auswählen.

ShelfMate sucht das Gerät über den Namen. Es findet den Scanner deshalb auch wieder, wenn er nach dem Energiesparmodus neu verbindet. Ein Druck auf den Auslöser weckt ihn.

### Kurze Lagerort-Codes

Da einige Scanner mit US-Tastaturlayout arbeiten, können Sonderzeichen oder Umlaute Probleme verursachen.

Dafür bietet ShelfMate kurze Lagerort-Codes an.

Im Lagerort-Editor Kurzen Scanner-Code verwenden auswählen, speichern und das Etikett neu drucken.

Bereits vorhandene Etiketten bleiben gültig.

Der kurze Code hat das Format:

```
SM:L:<8 Zeichen>
```

### Scanner ohne QR-Code-Unterstützung

Auch einfache Scanner, die nur Strichcodes lesen, können verwendet werden.

Dazu unter Einstellungen → Etiketten die Option Strichcode auswählen.

ShelfMate erzeugt dann Code-128-Strichcodes statt QR-Codes für Lagerorte und Steuer-Codes.

Das gilt auch für Boxen- und Regal-Etiketten.

Der Lagerort muss vorher gespeichert sein, damit seine kurze ID verwendet werden kann.

Die Codes passen beispielsweise auf Etiketten mit 50 × 30 mm.

Hinweis: Der Scanner selbst benötigt kein Display. Das Ergebnis jedes Scans wird in `scanner.result` ausgegeben.

Eine Inventur findet weiterhin über die Web-App statt, da dafür eine Anzeige benötigt wird.

---

## Vorschläge

Hat ShelfMate etwas für dich, zeigt der Reiter Aufgaben in der unteren Leiste einen Punkt. Dort stehen alle Vorschläge und offenen Aufgaben an einer Stelle. Der Scan-Knopf liegt in der Übersicht.

Dazu gehören:

### MHD erfassen

In Lagerorten mit „MHD beim Einlagern erfassen“ stehen hier alle Produkte ohne Datum. Datum eingeben, Packungen ankreuzen und setzen. Jede Packung steht einzeln in der Liste, zwei Parmesan erscheinen also zweimal. So kannst du ihnen verschiedene Daten geben. Der Scan-Knopf ist auf allen Reitern über der Leiste.

### Produktgruppen

ShelfMate erkennt ähnlich benannte Produkte und schlägt vor, sie zu einer Gruppe zusammenzufassen.

Einzelne Produkte können aus einem Vorschlag entfernt werden. Ganze Vorschläge lassen sich auch ignorieren.

### Mindestbestand

Anhand des Verbrauchs der letzten 30 Tage kann ShelfMate einen passenden Mindestbestand vorschlagen.

Die Funktion berücksichtigt regelmäßig verbrauchte Produkte.

Mit ✓ übernimmst du den Vorschlag, mit × verwirfst du ihn.

### Neue Produkte

Produkte, die der Scanner ohne Daten angelegt hat (siehe Unbekannte Produkte im Scanner-Modus), warten hier auf ihre Ergänzung.

### Inventur

Ist eine Inventur fällig, erscheint ebenfalls ein Hinweis.

Wichtig: ShelfMate übernimmt keine Vorschläge automatisch. Erst nach deiner Bestätigung werden Änderungen vorgenommen.

---

## Benachrichtigungen

ShelfMate kann bei wichtigen Ereignissen automatisch Nachrichten verschicken.

Unter den Adapter-Einstellungen wählst du einen unterstützten Benachrichtigungs-Adapter und den gewünschten Empfänger aus.

Unterstützt werden:

- Telegram
- telegrammenu2
- Pushover
- Signal
- WhatsApp
- Matrix
- E-Mail

Über Test kannst du prüfen, ob die Verbindung funktioniert.

Folgende Benachrichtigungen sind möglich:

### Mindestbestand erreicht

Meldung, sobald ein Produkt seinen Mindestbestand erreicht oder unterschreitet.

### MHD-Warnung

Tägliche Übersicht über bald ablaufende und bereits abgelaufene Produkte.

Die Uhrzeit lässt sich einstellen. Unter „Meldung an diesen Tagen vor dem Datum“ trägst du die Tage ein, an denen gemeldet wird, zum Beispiel `7,4,3,2,1,0`: Du bekommst eine Meldung 7 Tage vorher, dann am 4., 3., 2. und 1. Tag davor und am Tag selbst, dazwischen nichts. `0` ist der Tag selbst, `-1` ein Tag danach. Leer bedeutet täglich innerhalb der Warnfrist. In den Adapter-Einstellungen kannst du die Überschriften und die Zeile pro Produkt ändern. Folgende Platzhalter stehen zur Verfügung: `{name}`, `{brand}`, `{date}`, `{days}`, `{when}`, `{amount}`, `{place}`. Standard: `• {name} ({date}) – {place}`. Beispiel: `• {brand} {name}: {when}, {place}`.

### Inventur-Erinnerung

Erinnerung nach einer festgelegten Anzahl von Tagen ohne Inventur.

Mit dem Wert 0 ist die Erinnerung ausgeschaltet.

---

## Export und Backup

Unter Einstellungen → Daten stehen mehrere Möglichkeiten zur Verfügung.

### JSON-Backup

Erstellt eine vollständige Sicherung deiner ShelfMate-Daten.

Ein zuvor gespeichertes Backup kann später wieder importiert werden.

### CSV-Export

Exportiert den Bestand als CSV-Datei, beispielsweise zur Verwendung in Excel.

### PDF-Export

Erstellt eine druckbare Bestandsliste, sortiert nach Lagerorten.

Die PDF kann über das Teilen-Menü gespeichert oder gedruckt werden.

### Datenspeicherung

ShelfMate speichert die Bestandsdaten in der Datei:

```
shelfmate.json
```

Sie liegt im Datenverzeichnis des Adapters und nicht in der ioBroker-Objektdatenbank.

Beim Import eines Backups oder beim Löschen aller Daten wird der vorherige Stand als `shelfmate.json.bak` gesichert.

---

## Offline-Modus

ShelfMate kann auch bei kurzzeitig unterbrochener Verbindung genutzt werden, sofern die Web-App zuvor eingerichtet wurde und ein vertrauenswürdiges HTTPS-Zertifikat vorhanden ist.

Die App behält eine Kopie aller Daten auf dem Gerät: Produkte, Bestand, Lagerorte, Verlauf, MHD-Daten, Einstellungen, Hinweise und die Einkaufsliste. Sie wird angezeigt, wenn die Verbindung fehlt.

Einlagerungen, Entnahmen, das Anlegen und Ändern von Produkten und Lagerorten und die Inventur-Markierung werden offline zwischengespeichert. Ein Paket öffnen, als verdorben markieren, Rückgängig und die Abfrage unbekannter Barcodes bei Open Food Facts brauchen eine Verbindung.

Eine offline gebuchte Einlagerung ändert den Bestand sofort. MHD und geöffnet-Status der neuen Stücke werden ergänzt, sobald die Buchung gesendet wurde.

Sobald die Verbindung wieder verfügbar ist, überträgt ShelfMate die wartenden Aktionen automatisch.

So gehen Buchungen bei einem kurzfristigen Verbindungsabbruch nicht verloren.

---

## HTTPS und Zertifikate

Für die Kamera und den Offline-Modus benötigt ShelfMate HTTPS mit einem Zertifikat, dem das verwendete Gerät vertraut.

### HTTPS einrichten

1. In den Adapter-Einstellungen HTTPS verwenden aktivieren.
2. Ein vorhandenes Zertifikat auswählen oder ein neues erstellen.
3. Einstellungen speichern und die Instanz neu starten.

Über Selbstsigniertes Zertifikat erstellen erzeugt ShelfMate ein Zertifikat für den Hostnamen und die IP-Adressen des ioBroker-Rechners.

Das Zertifikat wird im ioBroker-Zertifikatsspeicher abgelegt, automatisch ausgewählt und ist 825 Tage gültig.

### Das iPhone fragt jedes Mal nach der Kamera

Auf dem iPhone fragt die App nach jedem Start erneut „Kamera erlauben?“. So werde ich die Frage los:

1. ShelfMate in Safari über seine Adresse öffnen, nicht über das Symbol auf dem Home-Bildschirm.
2. Den Scanner öffnen, auf Kamera starten tippen und auf Erlauben drücken.

Danach kommt die Frage nicht mehr, auch nicht in der App auf dem Home-Bildschirm. Kommt sie doch wieder, haben Safari und die Home-Bildschirm-App die Erlaubnis vergessen, dann die beiden Schritte wiederholen.

Alternativ kannst du eigene Zertifikate oder eine Zertifikatssammlung verwenden, beispielsweise über den ioBroker-Adapter acme.

Ein öffentlich vertrauenswürdiges Zertifikat, etwa von Let’s Encrypt, muss normalerweise nicht zusätzlich auf dem Smartphone installiert werden, sofern der aufgerufene Hostname dazu passt.

### Selbstsigniertes Zertifikat auf dem iPhone installieren

Diese Schritte wurden auf dem iPhone getestet:

1. ShelfMate in Safari öffnen: `https://<Host>:8120/`
2. In der App Einstellungen → Offline-Modus öffnen.
3. ioBroker-Zertifikat laden auswählen und den Download erlauben.

Alternativ steht die Zertifikatsdatei unter folgender Adresse bereit:

`https://<Host>:8120/iobrokerZertifikat.cer`

Anschließend auf dem iPhone:

1. Einstellungen → Allgemein → VPN & Geräteverwaltung öffnen.
2. Das heruntergeladene Profil auswählen und installieren.
3. Einstellungen → Allgemein → Info → Zertifikatsvertrauenseinstellungen öffnen.
4. Das installierte Zertifikat als vertrauenswürdig aktivieren.
5. ShelfMate neu öffnen.
6. Unter Offline-Modus → Erneut prüfen die Verbindung kontrollieren.

Installiere und vertraue nur Zertifikaten, deren Herkunft du kennst.

### Android

Die Einrichtung auf Android wurde bisher nicht getestet.

Die Zertifikatsdatei kann ebenfalls unter `https://<Host>:8120/iobrokerZertifikat.cer` heruntergeladen werden.

Je nach Android-Version wird ein eigenes CA-Zertifikat über die Sicherheits- oder Anmeldedateneinstellungen installiert.

Die Menünamen und das Verhalten können je nach Hersteller und Version abweichen.

### Zum Homescreen hinzufügen

iPhone: ShelfMate in Safari öffnen, das Teilen-Menü auswählen und Zum Home-Bildschirm antippen.

Android: ShelfMate im Browser öffnen und über das Browsermenü Zum Startbildschirm hinzufügen oder App installieren auswählen.

Danach lässt sich ShelfMate wie eine normale App starten.

---

## Angebote

ShelfMate liest die Angebote deiner Märkte selbst: Kaufland, REWE, Lidl, EDEKA, PENNY, HIT und ALDI. Alles ist eingebaut, du musst es nur einrichten: Jeder Markt hat in den Einstellungen einen eigenen Schalter (Abschnitt „ShelfMate liest die Angebote selbst“). Die Angebote erscheinen dann bei deinen Produkten, auf der Aufgabenseite und in der Ansicht „Alle Angebote“. Alle Märkte sind ausgeschaltet, bis du sie einschaltest.

Betreibst du schon eigene Skripte für REWE oder Kaufland, kannst du sie zusätzlich anbinden (Abschnitt „Eigene Skripte anbinden“). Das ist optional: ShelfMate schreibt dann die Suchregeln der Produkte in die Skripte und sieht in deren gespeicherten Angeboten nach.

### Eigene Skripte anbinden (optional)

1. Öffne die Einstellungen der Instanz und gehe zum Abschnitt „Angebote“.
   Tipp: Trage bei „Postleitzahl für die Filialsuche“ direkt über der Filialnummer deine Postleitzahl ein. Das Feld darunter bietet dann die Filialen in der Nähe zur Auswahl an. Die Nummer kann ich weiterhin von Hand eintragen. Bei REWE kommen nur Märkte mit Abholservice, bei Lidl gibt es noch keine Suche.
2. Schalte „Angebotssuchen meiner Produkte schreiben“ ein und trage bei „Datenpunkte für die Suchen“ den Datenpunkt „Suchregeln“ jedes Skripts ein.
3. Schalte „Angebote anzeigen und Suche prüfen“ ein und trage bei „Gespeicherte Angebote“ die Datenpunkte mit den gespeicherten Angeboten ein, zum Beispiel AngeboteAktuell, AngeboteNaechsteWoche und AngeboteArchiv des REWE-Skripts und AngeboteAktuell des Kaufland-Skripts. Gib allen Datenpunkten eines Markts denselben Namen, zum Beispiel „REWE“.
4. Speichere.

AngeboteArchiv sammelt die Angebote der letzten 12 Monate. Es wächst ab dem ersten Lauf des Skripts, denn REWE liefert nur die aktuelle und die nächste Woche. Aus ihm kommt später „Zuletzt im Angebot“.

Die Felder und das Angebotsschild erscheinen nur, wenn der jeweilige Schalter eingeschaltet ist.

### ShelfMate liest die Angebote selbst

Statt meiner Skripte kann ShelfMate die Angebote der Märkte selbst lesen. Jeder Markt hat einen eigenen Schalter, alle sind ausgeschaltet.

1. Öffne die Einstellungen der Instanz und gehe zum Abschnitt „Angebote“.
2. Schalte für ALDI „ALDI-Angebote abrufen“ ein. ALDI SÜD und ALDI Nord sind zwei Unternehmen, ich zeige sie gemeinsam als „ALDI“. Das Feld darüber nimmt eine Postleitzahl und bietet die Filialen von ALDI SÜD und ALDI Nord im Umkreis von 15 km an; die Filiale wird als `S-…` (SÜD) oder `N-…` (Nord) gespeichert, beides lässt sich mischen. Eine Anmeldung ist nicht nötig. Hake bis zu drei Filialen in der Liste an. Bei mehreren steht an jedem Angebot in „Alle Angebote“, in welchen es gilt. ALDI SÜD nennt nur den Tag, an dem ein Angebot beginnt, darum nehme ich als Ende den Samstag dieser Woche an (gelesen wird für jeden Tag von Montag bis Samstag dieser und der nächsten Woche, das dauert etwa eine Minute je Filiale). ALDI Nord nennt Start und Ende jedes Angebots und hat in allen Filialen dieselben Angebote. Die Seiten von ALDI sind keine offizielle Schnittstelle und können sich ändern.
3. Schalte für EDEKA „EDEKA-Angebote abrufen“ ein, gib deine Postleitzahl ein und wähle deinen Markt. Seine Nummer ist die Zahl aus der Adresse der Marktseite, zum Beispiel `042168` in `edeka.de/maerkte/042168/angebote/`. Eine Anmeldung ist nicht nötig. Hake bis zu drei Märkte in der Liste an. Bei mehreren steht an jedem Angebot in „Alle Angebote“, in welchen es gilt. ShelfMate liest die Angebotsseite, die sich jederzeit ändern kann.
4. Schalte für HIT „HIT-Angebote abrufen“ ein. Das Feld darüber nimmt eine Postleitzahl und bietet die HIT-Märkte in der Nähe an; hat kein Markt diese Postleitzahl, nehme ich die ersten drei oder zwei Ziffern. Du kannst den Namen deines Marktes auch von Hand eintragen, zum Beispiel `langen` aus `hit.de/maerkte/langen/angebote`, oder die ganze Adresse einfügen. Eine Anmeldung ist nicht nötig. Nach der Auswahl erscheint ein Feld für einen weiteren Markt, insgesamt höchstens drei. Jedes Angebot hat sein eigenes Gültig-von und Gültig-bis. Den App-Preis von HIT zeige ich als Card-Preis. Die Seiten von hit.de sind keine offizielle Schnittstelle und können sich ändern.
5. Schalte für Kaufland „Kaufland-Angebote abrufen“ ein und trage die Nummer deiner Filiale ein, zum Beispiel `DE1234`. Eine Anmeldung ist nicht nötig. Hake bis zu drei Filialen in der Liste an. Bei mehreren steht an jedem Angebot in „Alle Angebote“, in welchen es gilt.
6. Schalte für Lidl „Lidl-Angebote abrufen“ ein und trage die Nummer deiner Filiale ein, zum Beispiel `DE1234`. Eine Anmeldung ist nicht nötig. Das Feld darüber nimmt eine Postleitzahl und bietet die Filialen in der Nähe an. Hake bis zu drei Filialen in der Liste an. Bei mehreren steht an jedem Angebot in „Alle Angebote“, in welchen es gilt. Auch die Schnittstelle von Lidl (die der Lidl-Plus-App) ist inoffiziell und kann sich ändern.
7. Schalte für PENNY „PENNY-Angebote abrufen“ ein und trage die Nummer deines Marktes ein, zum Beispiel `230009`. Eine Anmeldung ist nicht nötig. Das Feld darüber nimmt eine Postleitzahl und bietet die Märkte in der Nähe an. Hake bis zu drei Märkte in der Liste an. Bei mehreren steht an jedem Angebot in „Alle Angebote“, in welchen es gilt. Märkte mit derselben Verkaufsregion haben dieselben Angebote und werden nur einmal gelesen. Die Seiten von penny.de sind keine offizielle Schnittstelle und können sich ändern.
8. Schalte für REWE „REWE-Angebote abrufen“ ein und trage die Nummer deines Marktes ein, zum Beispiel `123456` (hake bis zu drei Märkte in der Liste an), füge den Text des Zertifikats und des Schlüssels (PEM, einschließlich der Zeilen mit BEGIN und END) in die beiden Felder ein. ShelfMate speichert beides verschlüsselt. ShelfMate liefert kein Zertifikat mit, ich besorge es selbst (siehe „REWE-Zertifikat besorgen“ unten). Die Angebote kommen aus der Schnittstelle der REWE-App (der mobilen API von REWE). Die Schnittstelle von REWE ist inoffiziell und kann jederzeit nicht mehr funktionieren.
   Alternativ ohne Zertifikat: Wähle bei „REWE-Quelle“ „Nur Pickup-Shop“ und trage die Nummer und die Postleitzahl deines Marktes ein. ShelfMate liest dann die Abholangebote des REWE-Shops für deinen Markt, es wird nur der erste Markt gelesen. Das sind deutlich mehr Angebote als im Prospekt, aber es sind Shop-Preise, die vom Preis im Markt abweichen können, und die Schnittstelle nennt nur das Ende eines Angebots, keinen Start. Deshalb gilt ein Pickup-Angebot bis zu seinem Ende als aktuell, einen Start erfinde ich nicht, und es gibt keine „nächste Woche“. Die Angebote erscheinen als eigener Markt „REWE Pickup“. Mit „Beides“ hat das Zertifikat Vorrang: Jedes Angebot des Zertifikats bleibt mit seinem Marktpreis unverändert, der Pickup-Shop ergänzt nur Angebote, die dort sicher fehlen. Im Zweifel lasse ich das Pickup-Angebot weg. ShelfMate liest den Shop einmal am Tag mit Pausen zwischen den Seiten (etwa eine Minute) und lässt ihn nach einer Sperre (HTTP 403 oder 429) eine Zeit in Ruhe. Die Schnittstelle ist inoffiziell und kann jederzeit nicht mehr funktionieren.
9. Speichere.

ShelfMate liest Kaufland einmal am Tag. REWE wird ein paar Mal öfter gelesen, denn REWE nennt einen späteren Start (zum Beispiel ein Donnerstagsangebot) nur vorab. Lidl wird einmal am Tag gelesen, sonntags und montags zusätzlich, weil die neue Woche dort spät auftaucht. Jedes Lidl-Angebot behält seinen eigenen Zeitraum, es wird keine Woche erfunden. EDEKA liest ShelfMate einmal am Tag, sonntags und montags zusätzlich. EDEKA nennt nur das Ende eines Angebots, keinen Start. Deshalb gilt ein EDEKA-Angebot bis zu seinem Ende als aktuell, einen Start erfinde ich nicht, und es gibt bei EDEKA keine „nächste Woche“. Die Packungsgröße nennt EDEKA nicht verlässlich, darum steht bei EDEKA und anderen Märkten nur „REWE & EDEKA“ und kein Vergleich, welcher günstiger ist, solange die Größe fehlt. PENNY liest ShelfMate einmal am Tag, sonntags und montags zusätzlich. PENNY nennt weder Start noch Ende je Angebot. Die Tage leite ich aus dem Teil der Angebotsseite ab (Montag bis Samstag, Donnerstag bis Samstag oder Freitag bis Samstag), das ist eine Ableitung und keine Zusage von PENNY. Bei PENNY beginnt „diese Woche“ am Montag, sonntags zählt die Woche ab morgen also schon als diese Woche. Dauerhaft gesenkte Preise nimmt ShelfMate nicht als Angebot. Der PENNY-App-Preis steht getrennt und wird nicht als Preis des Angebots genommen. Das Lesen dauert etwa eine Minute, weil jede Rubrik einzeln abgefragt wird. Angebote ohne Preis (zum Beispiel „Spare 20 %“ oder „15 % Rabatt auf …“) nehme ich nicht auf, weil man sie nicht vergleichen kann. Die Uhrzeit ist bei jeder Installation etwas anders. Die Angebote liegen in den Datenpunkten `offers.kaufland.*`, `offers.rewe.*`, `offers.lidl.*` und `offers.edeka.*` der Instanz (diese Woche, nächste Woche, Archiv) und werden wie die gespeicherten Angebote eines Skripts gelesen, „Gespeicherte Angebote“ bleibt also leer. Das Archiv behält auch die Bilder. Schlägt ein Abruf fehl, bleiben die alten Angebote und der Datenpunkt `status` nennt den Grund. Das Log zeigt pro Abruf eine Zeile. Sobald ein Markt eingeschaltet ist, erscheint beim Produkt unter „Mehr“ das Feld für die Angebotssuche. HIT liest ShelfMate einmal am Tag, sonntags und montags zusätzlich, weil die Seite sonntags schon die neue Woche zeigen kann.

### REWE-Zertifikat besorgen

Die REWE-App trägt ein Zertifikat in sich (die Datei `mtls_prod.pfx`), mit dem sie sich beim REWE-Server ausweist. ShelfMate braucht es in zwei Teilen: als Zertifikat (PEM) und als Schlüssel. Beides holst du aus der App-Datei. Die Vorarbeit stammt aus dem Projekt [rewerse-engineering](https://github.com/ByteSizedMarius/rewerse-engineering), die Anleitung dort ist auf Englisch. Das Ganze ist inoffiziell und geschieht auf eigene Verantwortung.

**Per Skript (Windows):**

1. Lade die REWE-App als `.xapk`-Datei von einer Download-Seite, zum Beispiel [Uptodown](https://rewe.en.uptodown.com/android/download/1220537953-x). Achte auf die Knöpfe: Du willst die Datei selbst, nicht den Installer oder Store der Seite.
2. Öffne PowerShell in dem Ordner mit der Datei und führe diese Zeile aus. Sie lädt das Projekt, erlaubt Skripte nur für dieses Fenster und startet das Skript:

   ```powershell
   git clone https://github.com/ByteSizedMarius/rewerse-engineering; Set-ExecutionPolicy Bypass -Scope Process -Force; .\rewerse-engineering\docs\rewerse-engineering.ps1
   ```

3. Neben der App-Datei liegen danach Zertifikat und Schlüssel.

Das Skript öffnet die App-Datei im Speicher als ZIP, das mag der Windows Defender nicht und meldet eventuell eine Warnung. Lies das Skript vorher, bevor du es ausführst.

**Von Hand (jedes System):**

1. Lade die App als `.apk` oder `.xapk` herunter, zum Beispiel von [APKPure](https://apkpure.com/de/rewe-supermarkt/de.rewe.app.mobile/download). Die Version ist fast egal. Auch hier gilt: nicht auf den Installer oder Store der Seite klicken.
2. Benenne die Endung in `.zip` um und öffne die Datei als Archiv. Enthält sie die Datei `de.rewe.app.mobile.apk` (bei `.xapk`, das gibt es seit der App-Version 3.19), kopiere diese heraus, benenne sie ebenfalls in `.zip` um und öffne sie.
3. Gehe in den Ordner `res/raw` und kopiere `mtls_prod.pfx` heraus.
4. Teile die `.pfx` in Zertifikat und Schlüssel. Unter Windows geht das mit dem Skript des Projekts: `.\rewerse-engineering.ps1 -PfxPath "Pfad\zur\mtls_prod.pfx"`. Auf anderen Systemen nimmst du die openssl-Befehle von [Torben](https://github.com/torbenpfohl/rewe-discounts/blob/main/how%20to%20get%20private.pem%20and%20private.key.txt#L16). Die Datei nutzt ein altes Format (RC2-40-CBC). Mit neuem OpenSSL oder anderen Programmen kann es Probleme geben, dann musst du sie vorher in ein neueres Format umwandeln.

Zum Schluss öffnest du die beiden erzeugten Dateien in einem Texteditor und fügst den Inhalt in ShelfMate ein: Zertifikat bei „REWE-Zertifikat“, Schlüssel bei „REWE-Schlüssel“, jeweils mit den Zeilen `BEGIN` und `END`. Ohne Zertifikat kannst du stattdessen den Abholmarkt von REWE nutzen (siehe oben).

### Suche beim Produkt eintragen

1. Öffne das Produkt und tippe auf „Bearbeiten“.
2. Öffne „Mehr“.
3. Trage bei „Angebotssuche“ den Suchbegriff ein, so wie ihn die Skripte lesen, zum Beispiel `Barilla|Nudeln !!Glutenfrei` oder `regex:/barilla.*pasta/i`.
4. Trage bei Bedarf die Kategorie im Markt ein.
5. Speichere das Produkt.

Das Feld erscheint nur, wenn „Angebotssuchen meiner Produkte schreiben“ eingeschaltet ist.

### Und, oder und Pflichtbegriffe

Ein Leerzeichen oder `&&` verknüpft Begriffe mit „und“: Alle Wörter müssen im Namen vorkommen, in beliebiger Reihenfolge. Mit `|` oder `||` trennst du Alternativen (oder). `&&` und Leerzeichen binden stärker als `|`.

- `Barilla Pasta` findet nur Angebote, in deren Namen beide Wörter vorkommen.
- `Barilla|Rummo` findet Angebote mit Barilla oder Rummo im Namen.
- `Barilla Pasta | Rummo` findet Barilla mit Pasta oder alles von Rummo.
- `((Text))` muss irgendwo vorkommen: im Namen, in der Beschreibung oder in der Packungsgröße.
- `[[Text]]` muss in der Beschreibung vorkommen (bei Kaufland: Beschreibung und Einheit).
- `!!Wort` oder `!!"zwei Wörter"` schließt Angebote aus, in deren Name oder Beschreibung das vorkommt.

Eine Suche darf nur aus `((…))` und `[[…]]` bestehen, zum Beispiel `((De Cecco)) ((je 500 g))`. Nur Ausschlüsse reichen nicht. Eine Regex (`regex:/…/i`) durchsucht weiter Name und Beschreibung.

Die Kategorie lässt sich nicht mit `((…))` durchsuchen, dafür gibt es das eigene Feld „Kategorie“.

Die Skripte lesen dieselbe Schreibweise wie ShelfMate. Du brauchst dafür das REWE-Skript ab Version 1.6.0 und das Kaufland-Skript ab Version 0.5.0. Ältere Suchen mit `((Text))` funktionieren weiter, sie finden jetzt zusätzlich Treffer im Namen. `&&` sucht jetzt nur im Namen, früher auch in der Beschreibung.

### Nach Packungsgröße suchen

Die Packungsgröße zählt zur Beschreibung. Mit `((je 500 g))` findest du deshalb nur Angebote mit 500-g-Packungen, zum Beispiel `De Cecco | Rummo ((je 500 g))`. Soll das Wort nur in der Beschreibung stehen, nimm `[[je 500 g]]`. Das „je“ gehört dazu, damit „1500 g“ nicht mitzählt. Ob ein Angebot passt, siehst du an der Größe, die in der Vorschau hinter dem Namen steht.

### Begriffe antippen und Regex

Unter dem Feld wählst du mit drei Knöpfen, wie du die Suche aufbaust:

1. „Suchen“: Tippe auf einen Begriff, um ihn zur Suche hinzuzufügen (mit Leerzeichen, also „und“). Mit den Knöpfen `&&` und `||` setzt du Operatoren an die Cursorposition. Die Vorschläge stammen aus Name, Marke, Gruppe und Tags des Produkts. Tippe erneut, um den Begriff zu entfernen.

<p align="center"><img src="../images/offerChipsSearch.jpg" width="250"><br><sub>Mit „Suchen“ fügst du Begriffe hinzu. Die Vorschau zeigt die Treffer mit Preis.</sub></p>

2. „Ausschließen“: Tippe auf einen Begriff, um ihn mit `!!` auszuschließen. Die Vorschläge stammen aus den Treffern der Vorschau. Du siehst sofort, welche Treffer verschwinden.

<p align="center"><img src="../images/offerChipsExclude.jpg" width="250"><br><sub>Mit „Ausschließen“ schließt du Begriffe aus. Die Vorschläge kommen aus den Treffern.</sub></p>

3. „Regex“: Die bisherige Suche wird in eine Regex umgewandelt, die du frei weiter bearbeiten kannst. Eine Regex durchsucht Name und Beschreibung zusammen, deshalb kann sie einen Treffer mehr finden als die einfache Suche. Die Vorschau zeigt den Unterschied. Zurück zur einfachen Suche geht es nach einer Rückfrage, die Regex wird dabei ersetzt.

<p align="center"><img src="../images/offerRegex.jpg" width="250"><br><sub>Mit „Regex“ wird die Suche zu einer Regex, die du weiter bearbeiten kannst.</sub></p>

Eine Regex lässt sich mit normalen Suchtexten mischen. Trenne die Alternativen mit `|` („oder“): `regex:/^(?=.*\bbarilla\b)(?=.*\bpesto\b).*$/i | Bertolli Olivenöl` findet Barilla-Pesto und Bertolli-Olivenöl. Der Text rechts darf `!!`, `((…))` und `[[…]]` enthalten und durchsucht wie eine Regex Name und Beschreibung. ShelfMate macht daraus für die Skripte eine einzige Regex (höchstens 500 Zeichen). Mehrere Regex trennst du ebenfalls mit `|`, nie mit Komma oder Semikolon.

Verknüpfst du ein Angebot mit einem Produkt, das eine Regex als Suche hat, wird der Suchtext des Angebots mit `|` angehängt, die Regex bleibt unverändert.

### Name und Notiz für Bring

Name und Notiz gehören zum Produkt, nicht zur Angebotssuche. Du findest sie im Produkt unter „Gruppe & Tags“, sobald die Einkaufsliste aktiv ist:

1. „Name in Bring“: der Name, der auf der Liste steht, zum Beispiel `Nudeln`. Ist das Feld leer, gilt der Titel des Produkts. Der Name gilt für die ganze Gruppe.
2. „Notiz in Bring“: eine Notiz hinter dem Namen, zum Beispiel `Barilla`. Mehrere Notizen trennst du mit einem Komma.

Der Name wird bei jedem Weg auf die Einkaufsliste verwendet, nicht nur bei Angeboten.

### Angebote auf die Einkaufsliste

In der Aufgabenliste „Angebote“ hat jedes Produkt einen Einkaufswagen. Ein Tipp setzt das Produkt auf die Einkaufsliste, und zwar mit dem Bring-Namen und einer Notiz im Format des früheren BringManagers:

`Barilla · REWE 0,88 € bis 21.11.`

- Die eigene Notiz steht zuerst, danach die Angebote, getrennt durch ` · `. Bei mehreren Märkten steht vorne, welcher günstiger ist („REWE, Kaufland Angebot …“, mit Lidl und EDEKA zum Beispiel „Lidl, REWE, Kaufland, EDEKA Angebot …“).
- Ein Angebot, das später beginnt, steht davor mit Wochentag: `ab Do. 26.11.: REWE 0,79 € bis Sa. 28.11.`. Ein Donnerstagsangebot setzt zusätzlich das Etikett „dringend“; bei einem späteren Angebot verschwindet es am Tag, an dem das Angebot beginnt.
- Das Etikett „Rabatt“ wird gesetzt, solange ein Angebot läuft.
- Auch der normale Einkaufswagen in der Übersicht (und der automatische Eintrag bei Mindestbestand) schreibt die Notiz, wenn es Angebote gibt.

In „Alle Angebote“ hat jedes Angebot ebenfalls einen Einkaufswagen. Der Name wird dabei aufgeteilt: Eine Marke in Großbuchstaben am Anfang und eine Bezeichnung in Anführungszeichen kommen in die Notiz, der Rest ist der Name. Aus `K-PURLAND Hähnchen-Oberkeulenfleisch »Pollo Fino«` wird in Bring der Name `Hähnchen-Oberkeulenfleisch` mit der Notiz `K-PURLAND »Pollo Fino«`. Das gilt für alle Angebote, ein Name ohne Marke bleibt, wie er ist. Der Haken am Knopf bleibt, solange der Artikel auf der Liste steht.
- Das Angebotsbild wird übernommen. Es darf unter 700 KiB sein, größere Bilder verkleinert ShelfMate mit ImageMagick (auf dem Host installiert).
- Die Einträge auf der Liste werden stündlich und bei neuen Angeboten aktualisiert. Deine eigene Notiz bleibt dabei erhalten.
- Ein abgehakter Artikel kommt nie zurück: ShelfMate ändert nur Einträge, die noch auf der Liste stehen.

Das ersetzt das Skript BringManager. Schalte es ab, damit nichts doppelt geschrieben wird. Voraussetzung ist der Modus „Bring! direkt“. In den Einstellungen gibt es „Angebotsbild auf die Bring!-Liste übernehmen“.

### Vorschau

Sobald „Angebote anzeigen und Suche prüfen“ eingeschaltet ist, prüft ShelfMate beim Tippen, was die Suche in den gespeicherten Angeboten findet. Du siehst die Zahl der Treffer, bei jedem Treffer den Markt, den Namen, den Preis, die Gültigkeit und einen eventuellen Rabatt. Ohne Treffer steht dort, in wie vielen Angeboten gesucht wurde, und eine fehlerhafte Regex wird mit dem Grund angezeigt.

Die Vorschau nutzt dieselben Regeln wie meine Skripte. Gespeichert und gefunden wird weiterhin von den Skripten, die Vorschau schreibt nichts.

### Angebotsschild

Hat ein Produkt mit eigener Angebotssuche heute ein Angebot, trägt es in der Übersicht und in den Produktdetails ein rotes Schild mit einem Preisschild-Symbol und dem niedrigsten Preis. ShelfMate sucht dafür mit der Suche des Produkts in den gespeicherten Angeboten. Produkte ohne eigene Suche zeigen nichts.

In den Produktdetails stehen im Abschnitt „Angebote“ alle Treffer mit Markt, Preis und Gültigkeit. Angebote, die erst beginnen, tragen „ab“ und das Datum. Hat das Produkt gerade kein Angebot, steht dort „Zuletzt im Angebot“ mit dem letzten Treffer aus der Vorwoche oder dem Archiv. Abgelaufene Angebote erscheinen nie als Angebot, weder am Schild noch in den Aufgaben. Die App prüft das Datum selbst, auch wenn sie über Nacht geöffnet bleibt.

Alle Produkte mit einem Angebot stehen außerdem auf der Seite „Aufgaben“. Oben schaltest du mit „Aufgaben | Angebote“ um; der Schalter erscheint nur, wenn Angebote eingeschaltet sind, und zeigt die Zahl der Produkte mit Angebot. Neue Angebote erkennst du an einem Punkt am Tab „Aufgaben“. Er verschwindet, sobald du die Ansicht „Angebote“ einmal geöffnet hast, und kommt erst bei neuen Angeboten oder neuen Preisen wieder. Die Liste „Gesucht“ ist standardmäßig aufgeklappt; du kannst sie zuklappen, ShelfMate merkt sich das. Dort siehst du den Markt, den Preis und das Ende der Gültigkeit, das früheste Ende steht oben. Tippe auf eine Zeile, um das Produkt zu öffnen.

Angebote, die erst später starten (zum Beispiel am Donnerstag, wenn sonntags schon die Angebote der neuen Woche feststehen), erscheinen mit einem Marker „ab Do“ in der Akzentfarbe und dem Starttag, solange sie nicht gelten. Sobald sie starten, wird daraus das rote Angebotsschild. Hat ein Produkt mehrere Angebote, zum Beispiel eines für 1,69 € bis Samstag und ein anderes für 0,88 € ab Donnerstag, stehen alle untereinander in einer Kachel, zum Beispiel Kaufland 1,29 €, REWE 1,69 € und ab Do REWE 0,88 €. Bietet ein Markt zusätzlich einen Kartenpreis (zum Beispiel Kaufland Card XTRA), zeige ich nur diesen Kartenpreis an und markiere ihn in der Kachel mit „Card“, in der Detailansicht mit „mit Card“ unter dem Preis. Bei REWE-Angeboten mit Bonus steht der Kassenpreis, und links daneben in einer kleinen Marke in der Akzentfarbe der Bonus, zum Beispiel „+0,10 € Bonus“ vor „1,11 €“. So stehen alle Preise untereinander, denn der Bonus ist kein Rabatt, sondern Guthaben, das ich bei REWE später ausgeben kann. Der rote Preis im Angebotsschild ist der niedrigste Preis. Hinter dem Markt steht die Packungsgröße, zum Beispiel „250 g“, damit ich Angebote verschiedener Größen nicht aus Versehen vergleiche; sie steht bewusst nicht im kleinen Preisschild. In der Kachel stehen höchstens vier Zeilen. Ein Angebot, das später als die anderen derselben Woche startet (zum Beispiel am Donnerstag), trägt, wenn es schon gilt, ein „seit Do“ davor, solange es noch nicht gilt ein „ab Do“.

Der dritte Punkt „Alle Angebote“ zeigt die Angebote aller Märkte in einer Liste, nach Rubriken gruppiert. Die Rubriken der Märkte fasse ich zu wenigen gemeinsamen zusammen, zum Beispiel „Milch, Käse & Eier“. Oben suche ich nach einem Wort und filtere nach Markt, Rubrik und danach, ob das Angebot schon gilt oder später startet. Der Filter „Highlights“ fasst die Aktionsrubriken der Märkte zusammen, zum Beispiel „Highlights der Woche“, „Unsere Knüller“ oder „Knaller“. Ein Angebot, das schon zu einem Produkt gehört, trägt „Gekoppelt mit …“. Bei Angeboten ohne Mengenangabe, die Kaufland als Mengenangebot führt, steht „Mengenangebot“ hinter der Größe, denn dann gilt der Preis für mehr als eine Packung. Bei „3 für 6 €“ steht die Anzahl vor der Größe, zum Beispiel „3 × 250 g“.

Mit dem kleinen Link-Symbol rechts verbinde ich ein Angebot mit einem Produkt: Ich tippe auf das Symbol, suche in der Liste meiner ShelfMate-Produkte zum Beispiel „Bergkäse Aarla“ und tippe es an. ShelfMate nimmt die Wörter aus dem Namen des Angebots als Suchtext und trägt ihn beim Produkt ein. Hat das Produkt schon eine Angebotssuche, kommt der neue Text als weitere Möglichkeit mit „|“ dazu, eine Regex-Suche bleibt unverändert. Ist ein Angebot schon mit einem Produkt verbunden, ist das Symbol farbig. Neben jedem Angebot steht das Bild des Marktes, sofern der Markt eins liefert.

Darunter steht der Abschnitt „Gesucht“. Er listet alle Produkte mit eigener Angebotssuche, die gerade kein Angebot haben, mit dem Markt, dem Ende und dem Preis des letzten Angebots, oder mit „Noch kein Angebot gefunden“. Oben stehen die Produkte, die zuletzt im Angebot waren. Der Abschnitt ist standardmäßig eingeklappt, damit die Liste kurz bleibt; mit einem Tipp auf die Überschrift klappe ich ihn auf, und die Einstellung bleibt gemerkt.

ShelfMate schreibt die Regeln zwischen diese beiden Zeilen im Datenpunkt „Suchregeln“. Alles außerhalb bleibt, wie es ist:

```
# --- ShelfMate start (written by ShelfMate, do not edit) ---
# --- ShelfMate end ---
```

Jede Zeile hat die Form `Suche, Kategorie, Name auf der Einkaufsliste`. Ein einfacher Suchtext darf kein Komma und kein Semikolon enthalten, nimm dafür `|` oder eine Regex (höchstens 500 Zeichen, Flags i, m, s, u). Eine fehlerhafte Regel wird nicht geschrieben, im Log steht eine Warnung.

### Format der gespeicherten Angebote

ShelfMate liest dieses JSON, so speichern es meine Skripte. Die Daten `AngeboteAktuell`, `AngeboteNaechsteWoche`, `AngeboteVergangeneWoche` und `AngeboteArchiv` des REWE-Skripts und `AngeboteAktuell` und `AngeboteRoh` des Kaufland-Skripts passen.

```json
{
  "produkte": [
    {
      "name": "Barilla Classic Pasta",
      "beschreibung": "je 500-g-Pckg.",
      "kategorien": ["Nudeln und Reis"],
      "preisEuro": 0.88,
      "gueltigVon": "2026-11-19",
      "gueltigBis": "2026-11-21"
    }
  ]
}
```

Ein Angebot gilt heute, wenn heute zwischen `gueltigVon` und `gueltigBis` liegt. Beginnt es später, steht es mit „ab“ da. Liegt das Ende in der Vergangenheit, zählt es für „Zuletzt im Angebot“. Dasselbe Angebot in mehreren Datenpunkten zählt einmal.

Die Anzeige in der App gibt es in der Variante ohne ioBroker-Webadapter.

## Etiketten drucken

ShelfMate erstellt Etiketten als PNG-Bilder in der eingestellten Größe.

Diese lassen sich auf dem Smartphone speichern, teilen oder direkt drucken.

Unterstützt werden unter anderem:

- EAN-Etiketten
- QR-Etiketten
- Nur-QR-Etiketten
- Große Regal-Etiketten
- Boxen-Etiketten mit Inhalt
- „Geöffnet am“-Etiketten
- Gefrierfach-Etiketten

Welche Etikettentypen verfügbar sind, wählst du in den Instanz-Einstellungen im ioBroker-Admin unter „Etiketten-Knöpfe in der App“.

### Gefrier-Etiketten

Tippe auf der Produktseite auf „Gefrier-Etikett“ oder „Gefrier-EAN-Etikett“. Es öffnet sich ein Fenster:

- **Eingefroren am:** steht auf heute, du kannst ein anderes Datum wählen.
- **Zweite Zeile:** optional, zum Beispiel „Haltbar bis“ oder das Gewicht. Leer heißt, es steht keine zweite Zeile auf dem Etikett.
- **Mit Linie zum Schreiben:** erscheint, sobald ein Text drinsteht. Dann druckt ShelfMate dahinter eine Linie zum Ausfüllen.

Text und Haken lassen sich in den App-Einstellungen unter „Etiketten“ vorbelegen. Mit „OK“ erstellst du das Etikett.

### Beispiel: Niimbot B1

Die Etiketten lassen sich beispielsweise mit einem Niimbot B1 drucken.

Dafür kann der Drucker über CUPS auf einem Linux-Rechner als AirPrint-Drucker eingerichtet werden. Anschließend ist der Druck direkt vom iPhone möglich.

Die Einrichtung des Druckers ist kein Bestandteil von ShelfMate.

Weitere Informationen findest du unter dem Suchbegriff Niimbot CUPS AirPrint.

---

## Fragen, Ideen oder Fehler?

Falls etwas nicht funktioniert oder du eine Idee für ShelfMate hast, kannst du gerne ein Issue auf GitHub erstellen:

[GitHub – ShelfMate Issues](https://github.com/backfisch88/ioBroker.shelfmate/issues)

---

## Darstellung

Unter Einstellungen → Darstellung änderst du das Aussehen der App. Die Einstellungen gelten nur für dieses Gerät.

- Design: hell, dunkel oder automatisch.
- Akzentfarbe: die Farbe von gewählten Reitern, Knöpfen, Schaltern und den Abhak-Kreisen. Standard ist Blau. Wähle eine der Farben oder tippe auf das Farbrad für eine eigene Farbe. Plus und Minus bleiben immer grün und rot, egal welche Akzentfarbe du wählst.
- Hintergrundfarbe: die Farbe hinter den Kacheln. Standard ist Grau. Auch hier kannst du eine eigene Farbe wählen.
- Transparenz: der Regler bestimmt, wie durchsichtig die gläsernen Teile sind: die Leiste unten, der Scan-Knopf und die Meldungen. Die Kacheln bleiben unverändert. In der mittleren Stellung ist die Leiste fast klar wie bei iOS. Hat dein Gerät „Transparenz reduzieren“ eingeschaltet, bleibt das Glas milchig.

- Unschärfe: der zweite Regler bestimmt, wie stark das Glas den Hintergrund verwischt. In der mittleren Stellung ist es ein leichtes Verwischen wie bei iOS; nach unten wird das Glas fast scharf, nach oben milchiger. Er arbeitet zusammen mit dem Transparenz-Regler. Hat dein Gerät „Transparenz reduzieren“ eingeschaltet, bleibt das Glas milchig und beide Regler wirken nicht.

- Kachelgröße: der dritte Regler bestimmt, wie breit die Kacheln der Übersicht, der Angebote, der Lagerorte und des Verlaufs im Querformat und auf breiten Bildschirmen sind. Die Zahl daneben zeigt, wie viele Spalten gerade nebeneinander passen: auf dem iPhone quer zum Beispiel 3, auf einem sehr breiten Bildschirm entsprechend mehr. Die Zahl richtet sich immer nach der breiten Seite des Geräts, auch wenn ich es hochkant halte; hochkant bleibt es immer bei einer Spalte. Die Einstellungs-Boxen ordnen sich nach der Breite ebenfalls in bis zu 4 Spalten an. Die Einstellung gilt nur für das Gerät, auf dem ich sie ändere.

Die Suchleisten haben dieselbe Glasoptik wie die Leiste unten und folgen beiden Reglern. Sie bleiben beim Scrollen oben.

Die Schrift folgt der Textgröße deines Geräts (iOS: Einstellungen → Anzeige & Helligkeit → Textgröße; Android: Schriftgröße). Zoomen mit zwei Fingern bleibt aus.

Die Leiste unten faltet sich beim Runterscrollen zu einem kleinen Kreis mit dem aktuellen Symbol zusammen und öffnet sich beim Hochscrollen oder Antippen wieder.

Solange du einen Schalter, einen Abhak-Kreis oder den Regler-Knopf gedrückt hältst, erscheint eine Glasblase darum, wie du es von iOS kennst.
