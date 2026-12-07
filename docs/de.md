# Stan Nancy

## Überblick

Diese Integration bringt das **Stan-Netz** in Gladys: die Busse der Métropole du Grand Nancy. Sie liefert die **nächsten Abfahrten, in Echtzeit korrigiert, mit ihrer Verspätung**, an den Haltestellen deiner Wahl (drei im Formular, bis zu 10 weitere per Schaltfläche), gefiltert nach Linie und Richtung. Jede Haltestelle wird zu einem Gerät, das du auf einem Dashboard anzeigen und in Szenen nutzen kannst.

Die Daten stammen aus den **offiziellen Open Data von Stan** (Métropole du Grand Nancy, veröffentlicht von Fluo Grand Est) unter der Licence Ouverte 2.0 (Etalab): kein Konto und kein Schlüssel anzulegen. Der **Fahrplan** (GTFS) wird einmal am Tag erneut abgefragt, nur bei Änderungen heruntergeladen und von der Integration gespeichert. Die **Echtzeit** (GTFS-RT) des ganzen Netzes wird in **einer einzigen Anfrage für alle verfolgten Haltestellen** gelesen, standardmäßig jede Minute (alle 10 Minuten, wenn keine Haltestelle in der nächsten halben Stunde etwas ankündigt, nachts).

Stan liefert die **geschätzte Zeit seiner Busse für die nächsten zwei Stunden**: Diese Abfahrten haben ihre geschätzte Zeit und ihre Verspätung. Die anderen sind der **Fahrplan**, markiert mit „(Fahrplan)“ — ebenso ein Bus, der seine Endhaltestelle noch nicht verlassen hat: Stan wiederholt dann seinen Fahrplan, ohne Messung. **Ausfallende Fahrten** und **nicht bediente Haltestellen** (Umleitungen) werden angezeigt; ein bereits durchgefahrener Bus wird nicht mehr angekündigt, auch wenn er zu früh war.

Stan veröffentlicht **keine Verkehrsmeldungen** in seinen Open Data: Die Integration zeigt daher keine an. Die Störungsmeldungen bleiben auf [reseau-stan.com](https://www.reseau-stan.com/).

Dies ist eine **Cloud**-Integration: Sie kontaktiert nur `api.grandest2.cityway.fr` (Fahrplan) und `proxy.transport.data.gouv.fr` (Echtzeit). Nichts anderes verlässt dein Netzwerk.

## Voraussetzungen

- Gladys Assistant 5.3.0 oder neuer.
- Sonst nichts: Die Open Data von Stan brauchen kein Konto.

## Konfiguration

| Feld                | Was eintragen                                                                                                                                         |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Haltestelle 1, 2, 3 | Der Name der Haltestelle, wie er dort steht („Place Charles III - Point Central“, „Gare - Saint-Léon“), oder die Kennung eines Bahnsteigs („NYCOU0“). |
| Linie               | Nur diese Linie: „T1“ bis „T5“, „11“, „14exp“, „Corol“, „Citadine 1“. Leer: alle Linien der Haltestelle.                                              |
| Richtung            | Nur die Ziele mit diesen Wörtern: „Essey“, „Brabois \| Vandoeuvre“. Leer: beide Richtungen.                                                           |
| Lesen der Echtzeit  | Alle 30 Sekunden, jede Minute, alle 2 Minuten oder alle 5 Minuten.                                                                                    |
| Sprache der Texte   | Namen der Geräte, Zusammenfassungen und Ausgaben der Szenen. Haltestellennamen und Ziele bleiben auf Französisch.                                     |

Eine Haltestelle fasst die Bahnsteige eines Namens an einem Ort zusammen: „Place Stanislas - Dom Calmet“ liefert die Busse beider Richtungen. Achte auf ähnliche Namen: „Point Central“ ist die Haltestelle der T1, „Place Charles III - Point Central“ die der anderen Linien, 100 m entfernt. Derselbe Name in zwei Gemeinden ergibt zwei Haltestellen (Gambetta in Nancy und in Maxéville, Emile Gallé in Essey und in Heillecourt): Ihre Linien unterscheiden sie. Die Schaltfläche **Haltestelle suchen** liefert die Haltestellen mit einigen Wörtern, mit den Kennungen ihrer Bahnsteige und ihren Linien („Gare - Saint-Léon [NYKEN1, TRLEO0, TRLEO1] → T1, T2, T3, T4, 11, 16, Corol“). Einige Wörter reichen, wenn nur eine Haltestelle sie enthält. **Verbindung testen** fragt den Fahrplan erneut ab und liest jede Haltestelle sofort.

Eine Linie wird wie auf dem Bus geschrieben: „T1“ bis „T5“ (die Tempo-Linien; „tempo 1“ oder „1“ gehen auch), „11“ bis „67“, „14exp“ (der Express; „14“ geht auch), „Corol“, „Citadine 1“ und „Citadine 2“, „Pleine Lune“ (die Nachtlinie). Die Abendlinie **FLEXO** (ab République setzt der Bus jeden dort ab, wo er es wünscht) wird nicht angeboten: Die Open Data beschreiben sie als Schleife über eine erfundene Haltestelle, was einen Bus „Richtung République“ ab République ankündigen würde. Haltestellen **auf Bestellung** werden nie als Abfahrten angekündigt.

Mehr Haltestellen als die drei des Formulars (Zuhause, Arbeit, Schule…): **Haltestelle hinzufügen** nimmt dieselben drei Felder — Haltestelle, Linie, Richtung — und verfolgt bis zu 10 weitere Haltestellen. **Haltestellen auflisten** zeigt alle verfolgten Haltestellen nummeriert; **Haltestelle entfernen** nimmt diese Nummer (oder den Namen). Die hinzugefügten Haltestellen werden in der Konfiguration von Gladys gespeichert, also auch in seinen Sicherungen.

## Verwendung

### Geräte

Lege im Tab **Entdecken** die gewünschten Geräte an: **Stan \<Haltestelle\>**, mit der nächsten Abfahrt als Text („T1 → Essey Mouzimpré · 3 Min. (+1 Min. Verspätung)“), der Wartezeit der nächsten und der folgenden Abfahrt (Minuten) und der Verspätung der nächsten (Minuten, nur veröffentlicht, wenn sie in Echtzeit verfolgt wird).

Nachts, ohne Abfahrt in den nächsten drei Stunden, liefert das Gerät die erste Abfahrt des Morgens.

### Dashboard-Widget

![Das Widget der Stan-Abfahrten an Place Stanislas - Dom Calmet (generierte Illustration, kein Screenshot)](https://raw.githubusercontent.com/William-De71/gladys-stan-nancy/main/docs/assets/widgets.de.png)

**Abfahrten in Nancy**: die nächsten Abfahrten einer Haltestelle, kompakt. Eine Zeile pro Linie und Ziel, mit den nächsten zwei Abfahrten, jede mit ihrer Einheit („2 Min. · 17 Min.“; die Uhrzeit ab einer Stunde Wartezeit: „23:55 · 00:05“). Eine Abfahrt eines anderen Tages nennt ihren Tag („morgen 05:30“) und wird dann allein angezeigt. Innerhalb der Stunde ausfallende Fahrten und nicht bediente Haltestellen werden angezeigt („7 Min. · entfällt 18:58 · 22 Min.“) und färben die Zeile orange, wie eine Verspätung ab 5 Minuten. Ist eine Zeile zu lang, fällt zuerst die übernächste Abfahrt weg, dann die Ausfälle: Die nächste Abfahrt bleibt immer. Die Einstellung **Angezeigte Fahrten** legt die Zahl der Zeilen fest. Wähle eine verfolgte Haltestelle oder gib in den Widget-Einstellungen eine beliebige Haltestelle (und eine Linie) ein. Mit **Mehrere Haltestellen** zeigt ein Widget mehrere Haltestellen-Geräte: Die einer Haltestelle werden unter ihrem Namen zusammengefasst; bei verschiedenen Haltestellen beginnt jede mit einer Zeile mit ihrem Namen.

### Szenen

Auslöser, einmal pro Änderung (die erste Lesung dient nur als Ausgangswert):

- **Stan: Abfahrt bald**: Eine Abfahrt einer verfolgten Haltestelle fährt in 2, 3, 5, 10, 15 oder 20 Minuten ab, gerechnet nach ihrer Echtzeit-Schätzung.
- **Stan: Abfahrt entfällt**: Eine Fahrt der nächsten Stunde an einer verfolgten Haltestelle entfällt oder bedient die Haltestelle nicht (Umleitung).

Jeder liefert einen fertigen Satz, `{{triggerEvent.data.summary}}`, und seine Werte (Linie, Ziel, Uhrzeit, Verspätung…). Die Aktion **Stan: nächste Abfahrten** liefert dieselbe Art von Werten, für eine Nachricht oder eine Bedingung.

Beispiele:

- Wenn die T1 Richtung Essey Mouzimpré in 10 Minuten an Gare - Saint-Léon abfährt → die Flurlampe grün schalten.
- Wenn eine Abfahrt deiner Haltestelle entfällt → die Zusammenfassung vor dem Losgehen aufs Handy schicken.
- Jeden Werktag um 7:30 → die nächsten Abfahrten deiner Haltestelle lesen und vom Küchenlautsprecher ansagen lassen.

### Transport

Nur Cloud: Die Daten kommen aus dem Internet. Der Fahrplan einmal am Tag, die Echtzeit des ganzen Netzes in einer Anfrage.

## Fehlerbehebung

- **„Unbekannt oder mehrdeutig“**: Nutze **Haltestelle suchen** und kopiere den genauen Namen oder eine Bahnsteigkennung; für eine Linie ihren Namen wie auf dem Bus („T1“, „11“, „14exp“, „Corol“).
- **„(Fahrplan)“ nach einer Abfahrt**: Die Fahrt wird noch nicht in Echtzeit verfolgt (Stan sendet die nächsten zwei Stunden, und ein Bus an seiner Endhaltestelle hat keine Messung); die Uhrzeit ist die des Fahrplans.
- **Keine Abfahrt in der eingegebenen Richtung**: Die Ziele sind die letzten Haltestellen der Fahrten („Essey Mouzimpré“, „Vandoeuvre Brabois - H.“, „Laxou Sapiniere“, „Laneuveville Centre“); leere die Richtung, um alle zu sehen.
- **FLEXO fehlt**: Sie wird nicht angeboten, siehe Konfiguration.
- **Keine Verkehrsmeldungen**: Stan veröffentlicht sie nicht in seinen Open Data; siehe reseau-stan.com.
- **„Die Open Data von Stan antworten nicht“**: Die Integration versucht es bei jeder Lesung erneut; bis dahin kommen die Abfahrten aus dem gespeicherten Fahrplan.
- **Ein Problem melden**: Drücke **Diagnose** und kopiere die Zeilen, die mit „Stan diagnostic“ beginnen, aus dem Tab Protokolle in ein GitHub-Issue oder eine Antwort im Forum, mit den Versionen von Gladys und der Integration.
