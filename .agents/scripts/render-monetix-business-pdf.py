from pathlib import Path
import fitz

pdf_path = Path("attached_assets/Monetix-Monetise-Your-Radio-and-TV_(1)_(1)_1792349555068.pdf")
output_dir = Path(".agents/outputs/monetix-business-pdf")
output_dir.mkdir(parents=True, exist_ok=True)

document = fitz.open(pdf_path)
for page_number, page in enumerate(document, start=1):
    pixmap = page.get_pixmap(matrix=fitz.Matrix(1.0, 1.0), alpha=False)
    pixmap.save(output_dir / f"page-{page_number}.png")
print(f"Rendered {document.page_count} pages to {output_dir}")
