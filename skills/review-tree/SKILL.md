---
name: review-tree
description: Baut aus den Änderungen eines Branches (oder des Arbeitsverzeichnisses) einen interaktiven Review-Baum als HTML-Datei. Jede geänderte Datei hängt nach Kritikalität an Wurzel, Stamm, Ast, Zweig oder Blatt; Fachfremdes, Generiertes und Doku stehen als Vögel, Wolken und Blumen daneben. Mit Prüfpunkten je Datei, Diff, Abhaken, Befunden und Bericht. Verwenden, wenn der Nutzer Code strukturiert selbst reviewen will ("Review-Baum", "review tree", "Review vorbereiten", "Übersicht zum Prüfen", "was muss ich mir ansehen").
---

# Review-Baum

Der Skill bereitet ein Review für einen Menschen vor. Er ersetzt das Review nicht und sucht nicht selbst nach Fehlern. Das Ergebnis ist eine einzelne HTML-Datei: ein Baum, in dem die Lage einer Datei sagt, wie gründlich sie geprüft werden muss.

| Stufe (`level`) | Bild | Was dort hängt |
|---|---|---|
| `root` | Wurzel | Fehler kosten Geld, Daten oder Sicherheit oder sind nicht rückholbar: Migrationen und Schema, Preis- und Zahlungslogik, Checkout und Bestellung, Auth und Berechtigungen, Datei-Uploads, personenbezogene Daten, Eingriffe in Kernprozesse des Frameworks (Decorator, Overrides). |
| `trunk` | Stamm | Tragende Logik des Features, durch die praktisch jeder Aufruf läuft: zentrale Services, Controller und Routen, Validierung, Verdrahtung (DI, Konfiguration, Lifecycle). |
| `branch` | Ast | Eigenständige Teilfunktionen mit echter Logik: Subscriber, Loader, Hintergrundjobs, größere Frontend-Module. |
| `twig` | Zweig | Darstellung und Verdrahtung mit wenig Logik: Templates, kleine Komponenten, Structs, Entities. |
| `leaf` | Blatt | Kleinkram: Übersetzungen, Styles, Boilerplate, triviale Konfiguration. |
| `bird` | Tier auf der Wiese oder im Boden (Fuchs, Igel, Maus …) | Code- oder Konfigurationsänderungen, die fachlich nicht zum Feature gehören. |
| `cloud` | Wolke | Generiertes: Build-Ausgaben, Lock-Dateien, Source-Maps. Kein Diff in der Ansicht. |
| `flower` | Blume, Pilz, Pflanze | Doku und Begleitmaterial. |

Tests erkennt die Ansicht am Pfad und zeichnet sie als Früchte. Bei der Einordnung bekommen sie eine Stufe, die eine bis zwei weiter außen liegt als die des Codes, den sie absichern; die Ansicht verschiebt nichts von selbst.

## Ablauf

Das Skript liegt neben dieser Datei: `scripts/review-tree.mjs` (Node, keine Abhängigkeiten). Es wird aus dem Repository des Nutzers aufgerufen. Im Folgenden steht `RT` für `node "${CLAUDE_SKILL_DIR}/scripts/review-tree.mjs"`.

### 1. Umfang klären

- Vergleichsbasis: der Branch, in den gemergt wird. Ohne Angabe nimmt das Skript `origin/develop`, sonst `develop`, `master`, `main`. Im Zweifel aus den Projektregeln (Branch-Konvention) ableiten, nicht raten.
- Uncommittete Arbeit: `--worktree` nimmt geänderte und neue, nicht ignorierte Dateien des Arbeitsverzeichnisses dazu. Verwenden, wenn das zu prüfende Ergebnis noch nicht committet ist.
- `RT list [--base <ref>] [--worktree]` gibt Status, Zeilenzahlen und Pfade aus.

### 2. Verstehen, dann einordnen

- Projektregeln lesen (`AGENTS.md`, `CLAUDE.md`, README): Was dort als heikel benannt ist (z. B. Checkout, Zahlung, Kundendaten), gehört an die Wurzel.
- Spezifikation oder Plan des Features lesen, falls vorhanden, dann die Verdrahtung (Service-Definitionen, Routen).
- Alles, was `root` oder `trunk` werden könnte, wirklich lesen. Nur so werden Begründung und Prüfpunkte konkret und die Zeilennummern stimmen. Gleichförmige Massen (Übersetzungen, Styles, Boilerplate) über Muster einordnen.
- Streng bleiben: `root` und `trunk` zusammen sind selten mehr als 10 bis 15 % der Dateien. Hängt alles am Stamm, sagt der Baum nichts mehr.
- Fachfremd (`bird`) erst nach einem Blick in den Diff der Datei vergeben.
- Bei vielen Dateien kann die Einordnung an einen Subagenten gehen. Er bekommt dann diese Stufentabelle, das Dateiformat und den Auftrag, einzuordnen statt zu reviewen.

### 3. Einordnung schreiben

Nach `.review-tree/<id>/review.json` im Repository. `<id>` ist ein kurzer Name für das Review (Ticket oder Feature); er ist zugleich der Schlüssel, unter dem der Browser den Fortschritt speichert. Das Skript trägt `.review-tree/` in `.git/info/exclude` ein, die `.gitignore` des Projekts bleibt unberührt.

```json
{
  "id": "shop-42-wunschliste",
  "title": "Wunschliste",
  "subtitle": "Ein Satz, was das Feature tut",
  "base": "origin/develop",
  "groups": [
    { "name": "Warenkorb & Preise", "desc": "Ein Satz" }
  ],
  "entries": [
    {
      "match": "src/Service/PriceCalculator.php",
      "level": "root",
      "group": "Warenkorb & Preise",
      "why": "Ein bis zwei Sätze: Was hängt an dieser Datei, was passiert, wenn sie falsch ist?",
      "checks": [
        "Prüfpunkt ohne Codestelle",
        { "text": "Wird hier netto oder brutto gerundet, und passt das zur Steuerberechnung?", "line": 87 }
      ]
    },
    { "match": "src/**/*Collection.php", "level": "leaf", "group": "Datenmodell", "why": "Boilerplate." }
  ],
  "subs": [
    { "match": "src/Core/Checkout/Cart/Error/*.php", "sub": "Fehlermeldungen" },
    { "match": "tests/Unit/Cart/*.php", "sub": "Warenkorb-Ablauf" }
  ]
}
```

- `groups`: 4 bis 9 fachliche Bereiche. Jeder wird ein Hauptast; die Reihenfolge läuft von links nach rechts. Jede Datei am Baum braucht eine Gruppe, Tests die Gruppe ihres Codes. Vögel, Wolken und Blumen brauchen keine.
- `subs`: Unterthemen. Jeder Hauptast teilt sich in beschriftete Zweige, einen je Unterthema; auf jedem Zweig hängen die Dateien von innen (kritisch) nach außen (leicht), ohne Lücken. Die Zweige stehen gestaffelt am Ast, kleine innen, große außen, und nur so viele nebeneinander, wie samt Dateinamen Platz haben. Die Wurzeln tragen das Schild desselben Themas wie der Ast darüber. 2 bis 7 Unterthemen je Bereich, fachlich benannt und kurz (höchstens etwa 20 Zeichen): „Preisberechnung“, „Belege“, „Rule Builder“, nicht „Service“ oder „src“. Zusammen gehört, was man zusammen prüft: Klasse, ihr Test, ihr Template. Die Regeln sind eigene Globs (`match` wie unten, die spätere Regel gewinnt), damit auch Dateien, die ein Glob-Eintrag einsammelt, auf den richtigen Zweig kommen. Für einen Einzeleintrag geht auch `"sub"` direkt am Eintrag; es schlägt die Glob-Regeln. Wurzel- und Stammdateien brauchen kein Unterthema. Ohne `subs` bildet die Ansicht die Zweige aus der Ordnerstruktur; das ist ein Notbehelf mit Ordnernamen.
- `match`: Pfad oder Glob (`*` innerhalb eines Verzeichnisses, `**` über Verzeichnisse, `?`). Er trifft den ganzen Pfad ab Repository-Root oder das Pfadende ab einer Verzeichnisgrenze. Ein Eintrag ohne Platzhalter schlägt jeden Glob, unter gleichartigen gewinnt der spätere. Vorsicht bei gleichnamigen Dateien an mehreren Orten (`composer.json`): dort den längeren Pfad schreiben.
- Die Reihenfolge der Einträge ist innerhalb einer Stufe die Lesereihenfolge („Nächste offene“ folgt ihr): Schema vor Zugriffsschicht, Datensammler vor Verarbeitung.
- `why`: bei Einzeleinträgen Pflicht, kurz und konkret.
- `checks`: Fragen oder Aufträge an den Reviewer, keine Urteile. Bei `root` und `trunk` 3 bis 6, möglichst mit `line` (Zeile in der aktuellen Datei, an der die Stelle beginnt); bei `branch` 1 bis 3; weiter außen nur, wenn es etwas zu sagen gibt. Fällt beim Lesen etwas Verdächtiges auf, wird es ein Prüfpunkt mit Zeile.
- Sprache der Texte: die des Nutzers.
- Optional: `"worktree": true`, `"editor": "phpstorm" | "vscode" | "none"`.

### 4. Bauen

```bash
RT build .review-tree/<id>/review.json --check   # nur prüfen: jede geänderte Datei muss genau eingeordnet sein
RT build .review-tree/<id>/review.json           # schreibt .review-tree/<id>/review-tree.html
```

Das Skript bricht ab, wenn Dateien nicht eingeordnet sind, und nennt sie. Hinweise zu Einträgen oder Unterthemen ohne Treffer oder zu Zeilennummern jenseits des Dateiendes beheben, nicht übergehen. `--editor phpstorm|vscode|none` legt den Link „Im Editor öffnen“ fest (Standard `phpstorm`, unter WSL mit `//wsl.localhost/<Distro>`-Pfad).

### 5. Übergeben

Standard ist der lokale Modus, weil dort der Fortschritt auf der Platte liegt:

```bash
RT serve .review-tree/<id>/review.json    # im Hintergrund starten; gibt http://localhost:4711/ aus
```

- `serve` baut die Ansicht bei jedem Laden der Seite neu und schreibt Häkchen, Notizen und Befunde nach `.review-tree/<id>/state.json`. Der Dienst lauscht nur auf 127.0.0.1; ist der Port belegt, nimmt er den nächsten freien. Als Hintergrundprozess starten und dem Nutzer die ausgegebene Adresse nennen. Läuft er in einer Sitzung des Nutzers nicht mehr, neu starten; der Fortschritt bleibt erhalten.
- Ohne Dienst geht es auch: `RT build` und die HTML-Datei direkt öffnen (unter WSL `explorer.exe "$(wslpath -w <Datei>)"`, unter macOS `open`, unter Linux `xdg-open`). Dann liegt der Fortschritt nur im Browser (localStorage, Schlüssel ist die `id`).
- Dem Nutzer kurz sagen: wie viele Dateien je Stufe, welche Einordnungen unsicher waren, und welche Auffälligkeiten als Prüfpunkte im Baum stehen.
- Die HTML-Datei enthält die Diffs des Branches. Sie bleibt lokal und wird nicht veröffentlicht oder verschickt, außer der Nutzer verlangt es.

### 6. Nach weiteren Änderungen

Im Modus `serve` genügt Neuladen der Seite, sonst `RT build` erneut ausführen. Ein Häkchen gilt nur für den geprüften Stand: Hat sich die Datei seitdem geändert, zeigt die Ansicht sie wieder als offen. Liegt eine `state.json` vor und kennt git den geprüften Stand noch, zeigt der Diff dann nur die Änderungen seit der Prüfung (umschaltbar auf den gesamten Diff). Neue Dateien müssen in `review.json` nachgetragen werden, sonst bricht der Build ab.

### 7. Befunde abarbeiten

```bash
RT report .review-tree/<id>/review.json   # Befunde mit Datei, Zeile und Schweregrad sowie Notizen aus state.json; nennt auch veraltete Häkchen und Einträge zu Dateien, die nicht mehr zum Review gehören
```

Sagt der Nutzer, er sei durch oder es gebe Befunde, zuerst `RT report` lesen statt nachzufragen. Die Befunde sind die Aufgabenliste: Blocker zuerst, Fragen beantworten statt stillschweigend ändern, Kleinigkeiten gesammelt. Ohne `state.json` kopiert der Nutzer über „Bericht“ denselben Inhalt als Markdown in den Chat. Die `state.json` gehört dem Nutzer: lesen ja, verändern oder löschen nur auf seine Bitte. Mehrere offene Tabs und Browser sind unkritisch: je Datei gilt der jüngste Eintrag. Neu anfangen geht über „Mehr → Fortschritt zurücksetzen“. Fehlt die `state.json`, obwohl der Browser noch Einträge kennt, fragt die Ansicht beim Laden, ob sie übernommen oder verworfen werden sollen.

## Was die Ansicht kann

- Zoomen und Verschieben (Mausrad, Ziehen, Tasten `+` `-` `0`), Der Mauszeiger über dem Schild eines Asts oder Zweigs hebt dessen Dateien hervor. Ein Klick zoomt dorthin und hält die Hervorhebung fest; ein Klick auf dasselbe Schild löst sie, ein Klick auf ein anderes wechselt.
- Umschalter oben: **Tag** (gemalter Baum vor hellem Hintergrund), **Nacht** (Nachtbild, dunkle Oberfläche) und **Technik** und **Technik dunkel** (reduzierte Ansicht als Diagramm, hell oder dunkel: Linien statt Holz, flache Marken, Tests als gestrichelter Ring, alles außerhalb des Baums als Raster daneben). Die Wahl gilt für alle Reviews im selben Browser.
- Sehr kleine Reviews (bis 8 Dateien in der Krone) wachsen automatisch als Tanne: durchgehender Stamm, kurze Äste links und rechts. „Mehr → Baumform“ stellt je Review zwischen automatisch, Tanne und Laubbaum um.
- „Mehr → Äste nach Ordnern gliedern“ schaltet die Äste von den Themen auf die Ordnerstruktur um (Ast je Ordner, Zweig je Unterordner) und zurück. Die Themen sind zum Prüfen gedacht, die Ordner zum Wiederfinden.
- Klick auf eine Datei: Begründung, abhakbare Prüfpunkte, Notiz, Diff mit markierten Prüfstellen, Sprung in den Editor.
- Im Diff legt ein Klick auf eine Zeilennummer einen Befund an dieser Zeile an, mit Schweregrad Blocker, Frage oder Kleinigkeit. Die Datei bekommt einen Käfer mit Zähler in der Farbe des schwersten Befunds.
- `N` springt zur nächsten offenen Datei in der Reihenfolge der Kritikalität, die Leertaste hakt ab, `B` setzt einen Befund (Käfer), `D` öffnet den Diff, `L` die Liste mit Suche.
- „Umhängen“: Der Nutzer kann eine Datei auf eine andere Stufe setzen, wenn die Einordnung nicht passt.
- Das Bild gewinnt mit dem Fortschritt an Farbe und Licht, fertig geprüfte Bereiche blühen, bei 100 % regnet es Blätter.

## Bilder und Motive

Die Ansicht soll wie ein schönes Bild aussehen, nicht wie ein Diagramm. Dafür gibt es drei Ebenen, die jedes Review aus seiner `id` neu kombiniert (in der Ansicht unter „Mehr“ neu würfelbar):

**Hintergründe** liegen als Bilder in `assets/backgrounds/` (JPG, PNG oder WebP, quer, etwa 2560 × 1440). Der Build bettet bis zu acht davon ein; der Baum steht davor, das Bild gewinnt mit dem Fortschritt an Farbe.

- Mitgeliefert sind fünf gemalte Szenen (Morgen, Sommer, Abend, Nacht, Nebel). `scripts/make-backgrounds.sh [szene:seed ...]` malt sie neu; eine andere Zahl ergibt eine andere Landschaft. Neue Stimmungen sind ein Eintrag in `SCENES` in `assets/backgrounds/generator.html`. Das Skript braucht ein Headless-Chromium (Playwright-Cache oder `CHROME=/pfad`).
- Eigene Bilder des Nutzers (selbst gemalt, generiert oder lizenziert) einfach in den Ordner legen. Geeignet sind Landschaften im Stil von Anime-Hintergründen mit ruhiger Bildmitte und Wiese im unteren Drittel, ohne Figuren und ohne großen Baum. Keine fremden Wallpaper aus dem Netz ohne Lizenz hineinkopieren.
- Der Dateiname steuert die Lichtstimmung des Baums: Namen, die mit `nacht`, `abend` oder `morgen` beginnen, tönen Rinde, Laub und Gras passend ab.
- Eingebettet werden je Review ein Tag- und ein Nachtbild (Auswahl nach `id`), das hält die Datei klein; `--all-backgrounds` nimmt alle.
- `--no-backgrounds` baut ohne Bilder; dann zeichnet die Ansicht Himmel, Wolken und Berge selbst.

**Grafiken für Tiere, Blumen, Himmelsobjekte und Käfer** liegen als PNG in `assets/sprites/`: `sky` (eine schlichte Wolke; höchstens zwei generierte Dateien ziehen als Wolke neben der Krone, Sonne und Gewitter gibt es nicht), `soil` (Fundstücke im Boden für die übrigen generierten Dateien), `animals-ground` und `animals-air` (stehen bzw. schweben knapp über der Wiese), `animals-soil` (wühlen im Boden), `flowers`, und `bugs` (Befunde). Jedes Motiv steht für genau eine Datei oder einen Befund und ist anklickbar; reine Zierde (Baumbewohner, Schmetterlinge, unverlinkte Fundstücke) gibt es bewusst nicht. Mitgeliefert sind rund 80 Bilder aus Microsofts Fluent-Emoji-Set (MIT-Lizenz, Lizenztext liegt im Ordner). Jedes Review bettet eine andere Auswahl ein. Neue Bilder (quadratisch, transparenter Hintergrund, etwa 256 px) einfach in den passenden Ordner legen; nur frei lizenzierte oder eigene verwenden.

**Der Baum** (Krone, Äste, Stamm) wird im Browser einmal je Layout auf ein Canvas gemalt (`paintTree()` in `assets/template.html`): Schattenmasse, einzelne Blätter in drei Schichten vom Schatten ins Licht, Äste mit Licht- und Schattenkante, gemeinsames Licht von links oben, Stamm mit Rinde, der oben in die Astansätze ausläuft. Knoten und Beschriftung liegen als scharfes SVG darüber.

**Baumarten und Bewohner** stehen in `assets/template.html`:

- Neue Baumart: ein Eintrag in `TREES` (Rinde, Laub, Blattform, Frucht, Blüte). Neuer Vogel, neue Blume: ein Eintrag in `BIRDS` bzw. `FLOWERS`. Neue Blattform, Frucht oder Käferart: ein Zweig in `leafPath()`, `fruitSvg()` bzw. `bugSvg()`.
- Neue Motive nur, wenn sie etwas bedeuten: eine Datei, eine Stufe, ein Befund. Was nicht anklickbar ist, kommt nicht ins Bild.

Motive im Stil halten: Licht von links oben, je Form Schatten, Grundton und Licht, keine harten Konturen. Nach Änderungen an Bildern oder Motiven den Baum bauen und im Browser ansehen, bevor er übergeben wird.

## Weitergeben und in anderen Projekten nutzen

Der Skill ist ein Ordner ohne Abhängigkeiten außer Node (ab Version 18) und git. Er enthält nichts Projektspezifisches; alles Projektbezogene entsteht je Review unter `.review-tree/` im jeweiligen Repository und wird dort über `.git/info/exclude` ignoriert.

- Installation und Updates laufen über das Claude-Code-Plugin `review-tree` aus dem gleichnamigen Repository (Marketplace im selben Repository, siehe README). Ein Plugin ist je Rechner einmal installiert und gilt in allen Projekten.
- Soll er mit einem Projekt ausgeliefert werden, gehört er an den Ort, den dessen Regeln für Skills oder Plugins vorsehen.
- Der Editor-Link ist je Rechner einstellbar („Mehr → Editor-Link einstellen“), der Standard je Review über `"editor"` oder `--editor`.
- Die Sprache der Oberfläche ist Deutsch; die Texte der Einordnung folgen der Sprache des Nutzers.
- Die Grafiken stammen aus Microsofts Fluent-Emoji-Set (MIT, Lizenz liegt bei), die Hintergründe erzeugt `scripts/make-backgrounds.sh` selbst. Weitergabe ist damit unbedenklich.

## Grenzen

- Die Einordnung ist eine Einschätzung. Sie steht mit Begründung an jeder Datei, damit der Nutzer sie anzweifeln kann.
- Ein Knoten ist eine Datei. Kritische Codestellen in großen Dateien werden über Prüfpunkte mit Zeile sichtbar, nicht als eigene Knoten.
- Diffs über 400 KB, Binärdateien und Dateien mit sehr langen Zeilen werden nicht eingebettet; die Ansicht sagt das an der Stelle.
