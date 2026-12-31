# Dateien einlesen

Unter **Einlesen** siehst Du immer erst eine Vorschau: was neu ist, was zu einem Beleg gehört und welche Zeile ein Problem hat. Gespeichert wird erst mit **Übernehmen**, und Du kannst die ganze Übernahme zurücknehmen, solange niemand die Belege geändert hat, höchstens 90 Tage lang.

Höchstens 5 MB und 5.000 Zeilen je Datei. Die Datei selbst wird nicht aufgehoben.

## Eigene Tabelle (CSV, XLSX, ODS)

Eine Zeile je Beleg. Die Spalten dürfen beliebig heißen; übliche Namen erkennt die App selbst:

| Angabe | Erkannte Überschriften, zum Beispiel |
|---|---|
| Eigene Nummer | Beleg, Belegnummer, Nr. |
| Tag der Zahlung | Zahlung am, Bezahlt am, Zahlungsdatum |
| Empfänger | Empfänger, Lieferant, Firma |
| Zweck | Zweck, Verwendungszweck, Beschreibung |
| Bezahlter Betrag | Betrag, Zahlbetrag, Brutto |
| Rechnung | Rechnungsnummer, Rechnung vom, Rechnungsbetrag |
| Anteil je Position | der Name der Position, bei gleichen Namen mit dem Vorhaben davor |

Die Überschrift „Datum“ ordnet die App nicht zu, weil sie Rechnung oder Zahlung meinen kann. Dann fragt sie. Beim nächsten Mal kennt sie Deine Zuordnung.

Zahlen mehrere Förderungen einen Beleg, bekommt jede Position eine Spalte mit ihrem Anteil. Sind die Anteile zusammen höher als der Betrag, wird der Beleg gespeichert, zählt aber nirgends, bis Du ihn geklärt hast.

Steht im Zweck „Gehalt“, „Lohn“ oder „Personalkosten“, gilt die Zeile als Personalkosten und ist nur für Rollen sichtbar, die das dürfen. Prüf das in der Vorschau: Ein anderes Wort erkennt die App nicht.

## Kontoauszug (CAMT.053, XML)

Den gibt es im Onlinebanking als Umsatzdatei. Die App sucht zu jeder Zahlung den passenden Beleg und trägt Tag und Zahlungsnachweis ein. Ein zweiter Beleg entsteht dabei nicht. Findet sie keinen, bleibt die Zeile weg, bis Du sagst, was sie ist. Bei einem Geldeingang wählst Du die Position; hat das Vorhaben mehrere Förderer, steht jede Förderung einzeln zur Wahl.

## DATEV (Buchungsstapel, EXTF)

Bekommst Du von der Buchhaltung. Sag zuerst, welche Konten Bank oder Kasse sind: Nur eine Buchung dort ist eine Zahlung. So zählt eine Rechnung, die erst gebucht und dann bezahlt wurde, einmal. Der Stapel kennt den Tag der Zahlung nicht. Den trägst Du nach oder holst ihn aus dem Kontoauszug.

## Womit es geprüft ist

Mit nachgebauten Dateien, nicht mit echten Exporten einzelner Banken oder Programme. Passt eine Datei nicht, schick uns bitte die Überschriften, ohne echte Namen und Beträge.
