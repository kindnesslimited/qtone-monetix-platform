"""Read the supplied handover documents without extracting over application files."""
from pathlib import Path
from zipfile import ZipFile

import fitz

assets = Path("attached_assets")
output = Path("/tmp/monetix-handover-review")
output.mkdir(parents=True, exist_ok=True)

documents = [
    ("implementation", (assets / "Monetix-Agent-Implementation-Brief_1792218633028.pdf").read_bytes()),
]
with ZipFile(assets / "Monetix-Agent-Handover-Pack_1792218492128.zip") as archive:
    documents.append(("fasthub", archive.read("FastHub-SMS-API.pdf")))

for name, content in documents:
    with fitz.open(stream=content, filetype="pdf") as document:
        print(f"{name}: {len(document)} pages")
        document[0].get_pixmap(matrix=fitz.Matrix(1, 1)).save(output / f"{name}-page-1.png")
        (output / f"{name}.txt").write_text(
            "\n".join(page.get_text() for page in document), encoding="utf-8"
        )
