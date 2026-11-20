import fitz
from pathlib import Path
source = Path('attached_assets/Qtone-Rwanda-Business-Model_(1)_1792765872751.pdf')
doc = fitz.open(source)
print('pages', doc.page_count)
for i, page in enumerate(doc, start=1):
    print(f'page {i}: size={page.rect.width:.0f}x{page.rect.height:.0f}, text_chars={len(page.get_text())}, images={len(page.get_images(full=True))}')
    page.get_pixmap(matrix=fitz.Matrix(1.4, 1.4), alpha=False).save(f'.agents/outputs/qtone-business-model-page-{i}.png')
