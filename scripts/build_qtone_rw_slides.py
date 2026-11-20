"""Translate the existing approved static JSX deck; preserve layouts and numeric cells."""
from pathlib import Path
import json
import re
import shutil
import uuid

root = Path(__file__).resolve().parents[1]
source = root / "artifacts/qtone-business-presentation"
target = root / "artifacts/qtone-business-rw"
translations = json.loads((root / "scripts/qtone_slides_rw.json").read_text())
manifest = json.loads((source / "src/data/slides-manifest.json").read_text())
missing = set()
def translate(text):
    value = text.strip()
    if value in translations:
        return text.replace(value, translations[value])
    if value in ["QTONE", "SIGA ART RWANDA LTD", "SIGA ART RWANDA LTD · Rwanda", "✓", "A", "B", "C", "D"] or re.fullmatch(r"[\d,% .]+(?:RWF)?", value):
        return text
    if value:
        missing.add(value)
    return text

for slide in manifest:
    path = slide["filepath"]
    jsx = (source / path).read_text()
    jsx = re.sub(r"(?<=>)([^<>]+)(?=<)", lambda m: translate(m[1]), jsx)
    jsx = re.sub(r'alt="([^"]+)"', lambda m: f'alt="{translations.get(m[1], m[1])}"', jsx)
    (target / path).parent.mkdir(parents=True, exist_ok=True)
    (target / path).write_text(jsx)
    slide["id"] = str(uuid.uuid4())
    slide["title"] = re.search(r'<h1[^>]*>([^<]+)</h1>', jsx)[1]
    slide["description"] = slide["title"]
    slide["speakerNotes"] = ""
assert not missing, sorted(missing)
(target / "src/data/slides-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2))
css = (source / "src/index.css").read_text()
# Allow longer Kinyarwanda headings without reducing body or caption readability.
css += "\n.qt-title { font-size:4.2vw; }\n.qt-title.compact { font-size:3.8vw; }\n"
(target / "src/index.css").write_text(css)
for image in (source / "public").iterdir():
    if image.suffix in [".jpg", ".png"]:
        shutil.copy(image, target / "public" / image.name)
widget = target / "src/widgets/ImportedChart.tsx"
widget.write_text(widget.read_text().replace("values.reduce(", "values.reduce<number>("))
print("Built 21 Kinyarwanda slides from the approved English edition.")
