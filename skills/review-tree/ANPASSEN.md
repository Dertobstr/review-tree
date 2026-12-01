# Review-Baum anpassen

Nur lesen, wenn der Nutzer Bilder, Motive oder die Weitergabe des Skills ändern will. Pfade sind relativ zum Skill-Verzeichnis.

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

## Weitergeben

Der Skill ist ein Ordner ohne Abhängigkeiten außer Node (ab Version 18) und git. Er enthält nichts Projektspezifisches; alles Projektbezogene entsteht je Review unter `.review-tree/` im jeweiligen Repository und wird dort über `.git/info/exclude` ignoriert.

- Installation und Updates laufen über das Claude-Code-Plugin `review-tree` aus dem gleichnamigen Repository (Marketplace im selben Repository, siehe README). Ein Plugin ist je Rechner einmal installiert und gilt in allen Projekten.
- Soll er mit einem Projekt ausgeliefert werden, gehört er an den Ort, den dessen Regeln für Skills oder Plugins vorsehen.
- Der Editor-Link ist je Rechner einstellbar („Mehr → Editor-Link einstellen“), der Standard je Review über `"editor"` oder `--editor`.
- Die Sprache der Oberfläche ist Deutsch; die Texte der Einordnung folgen der Sprache des Nutzers.
- Die Grafiken stammen aus Microsofts Fluent-Emoji-Set (MIT, Lizenz liegt bei), die Hintergründe erzeugt `scripts/make-backgrounds.sh` selbst. Weitergabe ist damit unbedenklich.
