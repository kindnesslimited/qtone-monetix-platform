"""Produce a QTONE-branded Word/PDF pack from one reviewed content source."""
from pathlib import Path
import argparse
import json
import re
import shutil
from xml.sax.saxutils import escape
import pymupdf
from PIL import Image, ImageDraw, ImageOps
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Image as PdfImage, Table, TableStyle, PageBreak, KeepTogether
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "generated-artifacts/qtone-business"
ASSETS = OUT / "assets"
PUBLIC = ROOT / "artifacts/qtone-business-presentation/public"
BRAND, GOLD, CREAM, INK, MUTED = "#501627", "#BD9654", "#FCF8F1", "#35121D", "#6A545A"
CONTENT = ROOT / "scripts/qtone_business_content.json"
FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")
LABELS = {}


def tr(text):
    return LABELS.get(text, text)


def rounded(canvas, image, xy, size, radius):
    image = ImageOps.fit(image.convert("RGB"), size, centering=(0.5, 0))
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0]-1, size[1]-1), radius, fill=255)
    canvas.paste(image, xy, mask)


def make_images():
    ASSETS.mkdir(parents=True, exist_ok=True)
    PUBLIC.mkdir(parents=True, exist_ok=True)
    desktop = Image.open(ASSETS / "utilities-desktop.jpg")
    mobile = Image.open(ASSETS / "discover-mobile.jpg")
    canvas = Image.new("RGB", (2100, 1250), CREAM)
    d = ImageDraw.Draw(canvas)
    d.rounded_rectangle((60, 160, 1710, 1160), 34, fill=BRAND)
    rounded(canvas, desktop, (82, 184), (1606, 950), 16)
    d.polygon([(18, 1160), (1754, 1160), (1815, 1202), (0, 1202)], fill="#CAB7B5")
    d.rounded_rectangle((1485, 75, 2000, 1198), 58, fill=BRAND, outline=GOLD, width=4)
    rounded(canvas, mobile, (1503, 96), (479, 1081), 42)
    canvas.save(ASSETS / "qtone-product-hero.png", optimize=True)
    portrait = Image.new("RGB", (1040, 1320), CREAM)
    d = ImageDraw.Draw(portrait)
    d.rounded_rectangle((230, 16, 810, 1304), 65, fill=BRAND)
    rounded(portrait, mobile, (249, 36), (542, 1248), 43)
    portrait.save(ASSETS / "qtone-mobile-showcase.png", optimize=True)
    mark = Image.open(ROOT / "artifacts/qtone/public/pwa-icon-512.png").convert("RGB")
    mark.save(ASSETS / "qtone-mark.png")
    for name in ["utilities-desktop.jpg", "discover-mobile.jpg", "qtone-product-hero.png",
                 "qtone-mobile-showcase.png", "qtone-mark.png"]:
        shutil.copy(ASSETS / name, PUBLIC / name)


def scenario_rows():
    return [[tr("Monthly eligible utility sales"), tr("Creator reward pool · 2%")]] + [
        [f"{billion * 1_000_000_000:,} RWF", f"{billion * 20_000_000:,} RWF"]
        for billion in range(1, 11)
    ]


def share_rows():
    return [[tr("Qualified-view share"), tr("At 1 billion RWF sales"), tr("At 10 billion RWF sales")]] + [
        [f"{pct}%", f"{20_000_000 * pct // 100:,} RWF", f"{200_000_000 * pct // 100:,} RWF"]
        for pct in [1, 5, 10]
    ]


def view_rows():
    return [[tr(cell) for cell in row] for row in [
        ["Counter", "Meaning", "Enters the reward formula?"],
        ["Creator profile view", "At most once per signed-in member per creator in a rolling 30 days.", "No"],
        ["Qualified media playback", "Eligible, server-measured playback meeting the applicable policy.", "Yes, for the eligible Rwanda period"],
        ["External social view or click", "A provider view, profile link, like or website visit.", "Not by itself"],
    ]]


TABLES = {"scenarioTable": scenario_rows, "shareTable": share_rows, "viewTable": view_rows}


def blocks(chapter, data):
    for kind, text in chapter["blocks"]:
        if kind == "account":
            yield "p", text.replace("{account}", data["collectionAccountLabel"])
        else:
            yield kind, text


def pdf_image(name, width, maximum_height):
    im = Image.open(ASSETS / name)
    scale = min(width/im.width, maximum_height/im.height)
    return PdfImage(str(ASSETS / name), width=im.width*scale, height=im.height*scale, hAlign="CENTER")


def pdf_table(rows, width, styles):
    cells = [[Paragraph(escape(c), styles["th" if r == 0 else "td"]) for c in row] for r, row in enumerate(rows)]
    table = Table(cells, colWidths=[width/len(rows[0])] * len(rows[0]), repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor(BRAND)),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.HexColor("#F5EBE8"), colors.white]),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
        ("LEFTPADDING", (0, 0), (-1, -1), 9),
        ("LINEBELOW", (0, 1), (-1, -1), .3, colors.HexColor("#DDCDCB")),
    ]))
    return table


def build_pdf(data):
    pdfmetrics.registerFont(TTFont("QTBody", str(FONT_DIR / "DejaVuSans.ttf")))
    pdfmetrics.registerFont(TTFont("QTBold", str(FONT_DIR / "DejaVuSans-Bold.ttf")))
    styles = {
        "body": ParagraphStyle("body", fontName="QTBody", fontSize=9.5, leading=14.4, textColor=colors.HexColor(INK), spaceAfter=9),
        "h": ParagraphStyle("h", fontName="QTBold", fontSize=11, leading=15, textColor=colors.HexColor(BRAND), spaceBefore=10, spaceAfter=6),
        "title": ParagraphStyle("title", fontName="QTBold", fontSize=23, leading=28, textColor=colors.HexColor(BRAND), spaceAfter=10),
        "subtitle": ParagraphStyle("subtitle", fontName="QTBody", fontSize=11, leading=16, textColor=colors.HexColor(MUTED), spaceAfter=14),
        "caption": ParagraphStyle("caption", fontName="QTBody", fontSize=8, leading=11, textColor=colors.HexColor(MUTED), spaceAfter=10),
        "formula": ParagraphStyle("formula", fontName="QTBold", fontSize=12, leading=17, textColor=colors.HexColor(BRAND), spaceBefore=10, spaceAfter=13),
        "th": ParagraphStyle("th", fontName="QTBold", fontSize=9, leading=12, textColor=colors.white),
        "td": ParagraphStyle("td", fontName="QTBody", fontSize=9, leading=12, textColor=colors.HexColor(INK)),
    }
    target = OUT / f"{data.get('fileStem', 'QTONE-Rwanda-Creator-Economy')}.pdf"
    doc = SimpleDocTemplate(str(target), pagesize=A4, leftMargin=40, rightMargin=40, topMargin=38, bottomMargin=42,
                            title=data["title"], author=data["company"])
    story = []
    lockup = Table([[PdfImage(str(ASSETS / "qtone-mark.png"), width=44, height=44),
                     Paragraph("QTONE", ParagraphStyle("coverBrand", parent=styles["title"], fontSize=36, leading=42))]],
                   colWidths=[58, doc.width-58], hAlign="LEFT")
    lockup.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                               ("LEFTPADDING", (0, 0), (-1, -1), 0),
                               ("RIGHTPADDING", (0, 0), (-1, -1), 0)]))
    story += [lockup, Spacer(1, 9)]
    story += [Paragraph(tr("Create in Rwanda.<br/>Earn through everyday utilities."), ParagraphStyle("cover", parent=styles["title"], fontSize=29, leading=35))]
    story += [Paragraph(tr("RWANDA CREATOR ECONOMY · BUSINESS & PUBLIC-PARTNER OVERVIEW"), styles["caption"])]
    story += [pdf_image("qtone-product-hero.png", doc.width, 300), Spacer(1, 18)]
    story += [Paragraph(tr("Eligible utility purchases fund a 2% collective creator reward pool. Genuine qualified QTONE views determine each creator's approved share."), styles["subtitle"])]
    story += [Paragraph(escape(data["company"]), styles["h"]), Paragraph(escape(data["companyRole"]), styles["body"])]
    story += [Paragraph(tr("Rwanda only · Monthly sales targets: 1–10 billion RWF · Illustrative reward pool: 20–200 million RWF"), styles["body"])]
    story += [Paragraph(f"{tr('Prepared')} {data['date']}. {tr('Targets are not actual sales or guaranteed earnings. Product visuals use genuine QTONE application-preview captures.')}", styles["caption"])]
    for i, chapter in enumerate(data["chapters"]):
        story += [PageBreak(), Paragraph(f"{i+1:02d} / {escape(chapter['title'])}", styles["title"]),
                  Paragraph(escape(chapter["subtitle"]), styles["subtitle"])]
        if chapter.get("image"):
            story += [pdf_image(chapter["image"], doc.width, 168), Spacer(1, 9),
                      Paragraph(tr("Actual QTONE application preview; device frames are a designed composition."), styles["caption"])]
        content = list(blocks(chapter, data))
        for j, (kind, text) in enumerate(content):
            if kind in TABLES:
                story += [pdf_table(TABLES[kind](), doc.width, styles), Spacer(1, 12)]
            elif kind == "heading":
                heading = Paragraph(escape(text), styles["h"])
                if j+1 < len(content) and content[j+1][0] == "p":
                    story.append(KeepTogether([heading, Paragraph(escape(content[j+1][1]), styles["body"])]))
                    content[j+1] = ("skip", "")
                else:
                    story.append(heading)
            elif kind != "skip":
                story.append(Paragraph(escape(text), styles["formula" if kind == "formula" else "body"]))

    def chrome(canvas, document):
        canvas.saveState()
        canvas.setFillColor(colors.HexColor(BRAND))
        canvas.rect(0, A4[1]-7, A4[0], 7, fill=1, stroke=0)
        canvas.setStrokeColor(colors.HexColor("#D8C4BF"))
        canvas.line(40, 31, A4[0]-40, 31)
        canvas.setFillColor(colors.HexColor(MUTED))
        canvas.setFont("QTBody", 7.5)
        canvas.drawString(40, 19, tr("QTONE  |  SIGA ART RWANDA LTD  |  Rwanda creator economy"))
        canvas.drawRightString(A4[0]-40, 19, str(document.page))
        canvas.restoreState()
    doc.build(story, onFirstPage=chrome, onLaterPages=chrome)
    return target


def shade(cell, fill):
    shd = OxmlElement("w:shd")
    shd.set(qn("w:fill"), fill)
    cell._tc.get_or_add_tcPr().append(shd)


def word_table(doc, rows):
    table = doc.add_table(rows=0, cols=len(rows[0]))
    table.style = "Light Shading Accent 1"
    for i, row in enumerate(rows):
        cells = table.add_row().cells
        for cell, value in zip(cells, row):
            cell.text = value
            shade(cell, BRAND[1:] if i == 0 else ("F5EBE8" if i % 2 else "FFFFFF"))
            for paragraph in cell.paragraphs:
                for run in paragraph.runs:
                    run.font.name = "Aptos"
                    run.font.size = Pt(9)
                    run.bold = i == 0
                    run.font.color.rgb = RGBColor.from_string("FFFFFF" if i == 0 else INK[1:])
        if i == 0:
            repeat = OxmlElement("w:tblHeader")
            table.rows[0]._tr.get_or_add_trPr().append(repeat)
    doc.add_paragraph()


def build_word(data):
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Inches(8.27), Inches(11.69)
    sec.top_margin = sec.bottom_margin = Inches(.62)
    sec.left_margin = sec.right_margin = Inches(.56)
    normal = doc.styles["Normal"]
    normal.font.name, normal.font.size = "Aptos", Pt(10)
    normal.font.color.rgb = RGBColor.from_string(INK[1:])
    normal.paragraph_format.space_after = Pt(7)
    normal.paragraph_format.line_spacing = 1.10
    for name, size in [("Title", 29), ("Heading 1", 22), ("Heading 2", 12), ("Subtitle", 12)]:
        st = doc.styles[name]
        st.font.name = "Aptos Display" if name != "Subtitle" else "Aptos"
        st.font.size = Pt(size)
        st.font.color.rgb = RGBColor.from_string(BRAND[1:])
    doc.styles["Caption"].font.size = Pt(8)
    doc.styles["Caption"].font.color.rgb = RGBColor.from_string(MUTED[1:])
    sec.header.paragraphs[0].text = tr("QTONE  /  RWANDA CREATOR ECONOMY")
    sec.header.paragraphs[0].runs[0].font.size = Pt(8)
    footer = sec.footer.paragraphs[0]
    footer.text = "QTONE  |  SIGA ART RWANDA LTD                                             "
    field = OxmlElement("w:fldSimple")
    field.set(qn("w:instr"), "PAGE")
    footer._p.append(field)
    footer.runs[0].font.size = Pt(8)
    doc.add_picture(str(ASSETS / "qtone-mark.png"), width=Inches(.64))
    doc.add_paragraph("QTONE", "Title")
    doc.add_paragraph(tr("Create in Rwanda.<br/>Earn through everyday utilities.").replace("<br/>", "\n"), "Title")
    doc.add_paragraph(tr("RWANDA CREATOR ECONOMY · BUSINESS & PUBLIC-PARTNER OVERVIEW"), "Subtitle")
    doc.add_picture(str(ASSETS / "qtone-product-hero.png"), width=Inches(7.1))
    doc.add_paragraph(tr("Eligible utility purchases fund a 2% collective creator reward pool. Genuine qualified QTONE views determine each creator's approved share."), "Subtitle")
    doc.add_heading(data["company"], 2)
    doc.add_paragraph(data["companyRole"])
    doc.add_paragraph(tr("Rwanda only · Monthly sales targets: 1–10 billion RWF · Illustrative reward pool: 20–200 million RWF"))
    doc.add_paragraph(f"{tr('Prepared')} {data['date']}. {tr('Targets are not actual sales or guaranteed earnings. Product images: genuine QTONE application preview.')}", "Caption")
    for i, chapter in enumerate(data["chapters"]):
        doc.add_page_break()
        doc.add_heading(f"{i+1:02d} / {chapter['title']}", 1)
        doc.add_paragraph(chapter["subtitle"], "Subtitle")
        if chapter.get("image"):
            image = Image.open(ASSETS / chapter["image"])
            height = min(2.05, 7.1 * image.height/image.width)
            doc.add_picture(str(ASSETS / chapter["image"]), width=Inches(height*image.width/image.height), height=Inches(height))
            doc.add_paragraph(tr("Actual QTONE application preview; designed device framing."), "Caption")
        for kind, text in blocks(chapter, data):
            if kind in TABLES:
                word_table(doc, TABLES[kind]())
            else:
                doc.add_paragraph(text, "Heading 2" if kind in ["heading", "formula"] else "Normal")
    target = OUT / f"{data.get('fileStem', 'QTONE-Rwanda-Creator-Economy')}.docx"
    doc.save(target)
    return target


def verify(data, pdf_path, word_path):
    norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())
    pdf = pymupdf.open(pdf_path)
    pdf_text = norm(" ".join(p.get_text() for p in pdf))
    word = Document(word_path)
    word_text = norm(" ".join([p.text for p in word.paragraphs] +
                             [c.text for t in word.tables for r in t.rows for c in r.cells]))
    expected = []
    for c in data["chapters"]:
        expected += [c["title"], c["subtitle"]]
        for kind, text in blocks(c, data):
            expected += [v for row in TABLES[kind]() for v in row] if kind in TABLES else [text]
    missing = [s for s in expected if norm(s) not in pdf_text or norm(s) not in word_text]
    assert not missing, missing
    assert len(word.tables) == 3
    gov_pages = [i for i, p in enumerate(pdf) if norm(data.get("governmentHeading", "Government brief: youth digital work")) in norm(p.get_text())]
    assert len(gov_pages) == 1
    gov_index = gov_pages[0]
    assert data.get("governmentLastHeading", "Evidence before scale") in pdf[gov_index].get_text(), "Government brief must fit one page"
    government = next(c for c in data["chapters"] if c["title"] == data.get("governmentHeading", "Government brief: youth digital work"))
    assert all(norm(text) in norm(pdf[gov_index].get_text()) for _, text in blocks(government, data)), "Entire government brief must fit one page"
    brief = pymupdf.open()
    brief.insert_pdf(pdf, from_page=gov_index, to_page=gov_index)
    brief.save(OUT / f"{data.get('governmentStem', 'QTONE-Government-Youth-Opportunity-Brief')}.pdf")
    report = {"pdf_pages": len(pdf), "chapters": len(data["chapters"]), "word_tables": len(word.tables),
              "government_brief_page": gov_index+1, "content_blocks_checked": len(expected), "missing": missing,
              "reward_pool_at_1_billion_rwf": 20_000_000, "reward_pool_at_10_billion_rwf": 200_000_000,
              "example_creator_share": .05, "example_reward_rwf": 1_000_000}
    (OUT / "content-verification.json").write_text(json.dumps(report, indent=2))
    thumbs = []
    for p in pdf:
        pix = p.get_pixmap(matrix=pymupdf.Matrix(.40, .40))
        im = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
        thumbs.append(im)
    grid = Image.new("RGB", (4*252, ((len(thumbs)+3)//4)*355), "#E8DBD6")
    d = ImageDraw.Draw(grid)
    for i, im in enumerate(thumbs):
        x, y = (i % 4)*252+7, (i // 4)*355+7
        grid.paste(im, (x, y))
        d.text((x, y+im.height+3), f"PAGE {i+1}", fill=BRAND)
    grid.save(OUT / "pdf-review.jpg", quality=92)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--language", choices=["en", "rw"], default="en")
    args = parser.parse_args()
    if args.language == "rw":
        CONTENT = ROOT / "scripts/qtone_business_content_rw.json"
        OUT = ROOT / "generated-artifacts/qtone-business-rw"
        OUT.mkdir(parents=True, exist_ok=True)
        LABELS = json.loads((ROOT / "scripts/qtone_business_labels_rw.json").read_text())
    data = json.loads(CONTENT.read_text())
    if args.language == "en":
        make_images()
    verify(data, build_pdf(data), build_word(data))
