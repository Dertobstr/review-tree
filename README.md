# review-tree

Ein Skill für [Claude Code](https://code.claude.com), der ein Code-Review für einen Menschen vorbereitet. Er baut aus den Änderungen eines Branches einen interaktiven Review-Baum als einzelne HTML-Datei. Die Lage einer Datei im Baum sagt, wie gründlich sie geprüft werden muss:

| Stufe | Was dort hängt |
|---|---|
| Wurzel | Fehler kosten Geld, Daten oder Sicherheit: Migrationen, Zahlung, Auth, personenbezogene Daten |
| Stamm | Tragende Logik des Features: zentrale Services, Controller, Validierung, Verdrahtung |
| Ast | Eigenständige Teilfunktionen mit echter Logik |
| Zweig | Darstellung und Verdrahtung mit wenig Logik |
| Blatt | Übersetzungen, Styles, Boilerplate |
| Tiere, Wolken, Blumen | Fachfremde Änderungen, Generiertes, Doku |

Jede Datei hat eine Begründung, Prüfpunkte mit Zeilenangabe und ihren Diff. Häkchen, Notizen und Befunde (Blocker, Frage, Kleinigkeit) lassen sich direkt in der Ansicht setzen und danach als Bericht wieder an Claude geben. Der Skill sucht nicht selbst nach Fehlern; er ordnet ein und lenkt den Blick.

Die Oberfläche ist deutsch.

## Voraussetzungen

- Claude Code
- Node.js ab Version 18
- git

## Installation

Das Repository ist zugleich Plugin und Plugin-Marketplace. In Claude Code:

```
/plugin marketplace add Dertobstr/review-tree
/plugin install review-tree@review-tree
```

Oder in der Shell:

```bash
claude plugin marketplace add Dertobstr/review-tree
claude plugin install review-tree@review-tree
```

Das Plugin gilt danach für alle Projekte auf dem Rechner (Scope `user`). Mit `--scope project` landet es stattdessen in der `.claude/settings.json` eines Projekts.

### Aktualisieren

Das Plugin hat keine feste Versionsnummer; jede neue Commit-Version auf `main` gilt als Update.

```bash
claude plugin marketplace update review-tree
claude plugin update review-tree@review-tree
```

Automatische Updates sind bei Marketplaces außerhalb des offiziellen Verzeichnisses standardmäßig aus. Einschalten lassen sie sich in `/plugin` unter *Marketplaces*.

### Entwicklung am eigenen Klon

Statt von GitHub lässt sich der Marketplace auch aus einem lokalen Klon hinzufügen. Dann lädt Claude Code den Skill direkt aus dem Klon, Änderungen wirken ab der nächsten Sitzung oder nach `/reload-plugins`:

```bash
claude plugin marketplace add ~/pfad/zu/review-tree
claude plugin install review-tree@review-tree
```

## Nutzung

In einem Repository mit einem Feature-Branch:

```
/review-tree
```

Der lange Name `/review-tree:review-tree` funktioniert ebenso. Optional folgen Argumente:

| Aufruf | Wirkung |
|---|---|
| `/review-tree` | Basis selbst bestimmen, einordnen, bauen, Dienst starten |
| `/review-tree main` | `main` als Vergleichsbasis |
| `/review-tree --worktree` | Uncommittete Änderungen einbeziehen |
| `/review-tree report` | Befunde des jüngsten Reviews abarbeiten |
| `/review-tree serve` | Dienst für das jüngste Review neu starten |

Ein erneuter Aufruf auf demselben Branch schreibt die vorhandene Einordnung fort, der Fortschritt bleibt erhalten.

 Claude liest die Änderungen gegen den Zielbranch (ohne Angabe `origin/develop`, `develop`, `master` oder `main`), ordnet jede Datei ein, schreibt die Einordnung nach `.review-tree/<id>/review.json` und baut daraus `.review-tree/<id>/review-tree.html`. Standard ist ein lokaler Dienst unter `http://localhost:4711/`, der den Fortschritt in `.review-tree/<id>/state.json` speichert. Sagt man Claude danach, man sei durch, liest es die Befunde mit `report` ein und arbeitet sie als Aufgabenliste ab.

`.review-tree/` wird in `.git/info/exclude` eingetragen; die `.gitignore` des Projekts bleibt unberührt.

Das Skript lässt sich auch ohne Claude aufrufen:

```bash
node skills/review-tree/scripts/review-tree.mjs list   [--base <ref>] [--worktree]
node skills/review-tree/scripts/review-tree.mjs build  <review.json> [--check] [--editor phpstorm|vscode|none]
node skills/review-tree/scripts/review-tree.mjs serve  <review.json> [--port 4711]
node skills/review-tree/scripts/review-tree.mjs report <review.json>
```

Das Dateiformat der `review.json` und alle Optionen beschreibt [`skills/review-tree/SKILL.md`](skills/review-tree/SKILL.md).

## Grenzen

- Die Einordnung ist eine Einschätzung des Modells. Sie steht mit Begründung an jeder Datei, damit man sie anzweifeln und in der Ansicht umhängen kann.
- Ein Knoten ist eine Datei. Kritische Stellen in großen Dateien werden über Prüfpunkte mit Zeile sichtbar, nicht als eigene Knoten.
- Diffs über 400 KB, Binärdateien und Dateien mit sehr langen Zeilen werden nicht eingebettet.
- Die HTML-Datei enthält die Diffs des Branches. Sie ist für den lokalen Gebrauch gedacht und sollte nicht weitergegeben werden, wenn der Code vertraulich ist.
- Ohne den lokalen Dienst liegt der Fortschritt nur im `localStorage` des Browsers.

## Entwicklung

```bash
node --test                                # Test gegen ein Wegwerf-Repository
claude plugin validate .                   # Plugin-Manifest prüfen
claude --plugin-dir . -p "/review-tree"    # Plugin für eine Sitzung laden, ohne Installation
```

`skills/review-tree/scripts/make-backgrounds.sh` malt die Hintergrundbilder neu (braucht ein Headless-Chromium).

## Lizenz und Bildnachweis

Der Code steht unter der [MIT-Lizenz](LICENSE).

Die Tier-, Pflanzen- und Käfergrafiken unter `skills/review-tree/assets/sprites/` stammen aus [Microsofts Fluent Emoji](https://github.com/microsoft/fluentui-emoji) und stehen unter der MIT-Lizenz (`assets/sprites/LICENSE-fluentui-emoji.txt`). Die Hintergrundbilder erzeugt `assets/backgrounds/generator.html` prozedural.
