# Gesamtexport

[English](#english)

Die ZIP-Datei aus **Einstellungen → Gesamtexport**, Schema-Version 2.

- `manifest.json`: `schemaVersion`, `exportedAt`, `organizationId`, `databaseVersion` (letzte Migration), `counts` (Zeilen je Tabelle), `missingFiles`, `corruptFiles`, `undecryptable` und unter `files` die SHA-256 jeder anderen Datei.
- `data/<tabelle>.jsonl`: eine Zeile JSON je Datensatz, alle Spalten. Verschlüsselte Spalten stehen entschlüsselt unter ihrem Namen ohne `_encrypted`.
- `data/<tabelle>.csv`: dieselben Zeilen für eine Tabellenkalkulation (Semikolon, UTF-8), ohne Binärdaten.
- `files/<sha256>`: hochgeladene Dateien, eine je Inhalt. Namen und Zuordnung stehen in `data/file.jsonl`.

Beträge sind ganze Cent, Tage `YYYY-MM-DD`. Passwörter, Tokens, Sitzungen und zweite Faktoren fehlen. Eine ZIP fasst höchstens 65.535 Dateien und 4 GB. Darin stehen Namen und Gehälter: Heb sie so sicher auf wie die Belege selbst.

## English

The ZIP file from **Settings → Full export**, schema version 2.

- `manifest.json`: schema version, time, organisation, last migration, rows per table, files that were missing, damaged or could not be decrypted, and the SHA-256 of every other file.
- `data/<table>.jsonl`: one line of JSON per record, all columns. Encrypted columns appear decrypted under their name without `_encrypted`.
- `data/<table>.csv`: the same rows for a spreadsheet (semicolon, UTF-8), without binary data.
- `files/<sha256>`: uploaded files, one per content. Names and places are in `data/file.jsonl`.

Amounts are whole cents, days `YYYY-MM-DD`. Passwords, tokens, sessions and second factors are left out. One ZIP holds at most 65,535 files and 4 GB. It contains names and salaries: keep it as safe as the receipts themselves.
