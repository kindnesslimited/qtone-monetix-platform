"""Build a source-preserving Monetix brochure and genuine product-image assets."""
from pathlib import Path
from io import BytesIO
import json
import re
import shutil
import zipfile
import fitz
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageOps
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.table import Table as WordTable
from docx.text.paragraph import Paragraph as WordParagraph
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Image as PdfImage,
    Table, TableStyle, PageBreak, KeepTogether,
)
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "generated-artifacts/monetix-business"
ASSETS = OUT / "assets"
PUBLIC = ROOT / "artifacts/monetix-business-presentation/public"
SOURCE = ROOT / "attached_assets/Monetix-Business-Overview-october_26_(3)_1793614877542.docx"
GREEN = "#0D3D2F"
INK = "#153C30"
PALE = "#EDF5F0"
MUTED = "#526A60"
FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")


def text_normalize(text):
    return re.sub(r"\s+", " ", text.replace("\xa0", " ")).strip()


def extract_source():
    doc = Document(SOURCE)
    chapters = []
    skipped = []
    for element in doc.element.body:
        if element.tag == qn("w:p"):
            text = text_normalize(WordParagraph(element, doc).text)
            if not text:
                continue
            if text == "." or text.startswith("Illustrative stock photography"):
                skipped.append(text)
                continue
            if re.match(r"^0[1-6]\s*[•|]", text):
                chapters.append({"title": text, "blocks": []})
            elif chapters:
                chapters[-1]["blocks"].append({"type": "p", "text": text})
        elif element.tag == qn("w:tbl"):
            rows = [[text_normalize(c.text) for c in r.cells] for r in WordTable(element, doc).rows]
            chapters[-1]["blocks"].append({"type": "table", "rows": rows})
    assert len(chapters) == 6, f"Expected six source sections, found {len(chapters)}"
    return chapters, skipped


def font(size, bold=False):
    return ImageFont.truetype(str(FONT_DIR / ("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf")), size)


def rounded_image(canvas, image, xy, size, radius=20, contain=False):
    image = image.convert("RGB")
    image = ImageOps.contain(image, size) if contain else ImageOps.fit(image, size, centering=(0.5, 0))
    mask = Image.new("L", image.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, image.width-1, image.height-1), radius, fill=255)
    canvas.paste(image, xy, mask)


def make_product_images():
    OUT.mkdir(parents=True, exist_ok=True)
    PUBLIC.mkdir(parents=True, exist_ok=True)
    svg = ROOT / "artifacts/radio-control/public/monetix-logo.svg"
    vector = fitz.open(stream=svg.read_bytes(), filetype="svg")
    pdf = fitz.open("pdf", vector.convert_to_pdf())
    pdf[0].get_pixmap(matrix=fitz.Matrix(3, 3), alpha=True).save(str(ASSETS / "logo.png"))
    for name in ["monetix-logo.svg", "monetix-logo-light.svg"]:
        shutil.copy(ROOT / "artifacts/radio-control/public" / name, PUBLIC / name)
    desktop = Image.open(ASSETS / "discover-desktop.jpg")
    mobile = Image.open(ASSETS / "creator-mobile.jpg")
    # These are device compositions of unmodified screenshots, not invented UI.
    canvas = Image.new("RGB", (2100, 1300), GREEN)
    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle((100, 155, 1695, 1170), 36, fill="#07251D", outline="#5D8171", width=3)
    rounded_image(canvas, desktop, (125, 185), (1545, 950), 18)
    draw.polygon([(55, 1170), (1740, 1170), (1810, 1210), (5, 1210)], fill="#CCDCD3")
    draw.rounded_rectangle((1480, 270, 1970, 1260), 65, fill="#061E18", outline="#BBD2C5", width=5)
    rounded_image(canvas, mobile, (1498, 292), (454, 945), 45)
    canvas.save(ASSETS / "monetix-product-hero.png", optimize=True)
    # Mobile creator close-up, intentionally large enough to read.
    portrait = Image.new("RGB", (1050, 1350), PALE)
    d = ImageDraw.Draw(portrait)
    d.rounded_rectangle((210, 28, 840, 1322), 70, fill=GREEN)
    rounded_image(portrait, mobile, (229, 49), (592, 1250), 48)
    portrait.save(ASSETS / "monetix-creator-mobile.png", optimize=True)
    # Genuine side-by-side public discovery and creator page.
    duo = Image.new("RGB", (2100, 1200), PALE)
    d = ImageDraw.Draw(duo)
    d.rounded_rectangle((35, 50, 1440, 1135), 24, fill=GREEN)
    rounded_image(duo, Image.open(ASSETS / "creator-desktop.jpg"), (55, 70), (1365, 1045), 12)
    d.rounded_rectangle((1510, 45, 2040, 1155), 48, fill=GREEN)
    rounded_image(duo, mobile, (1528, 65), (494, 1070), 30)
    duo.save(ASSETS / "monetix-creator-showcase.png", optimize=True)
    for name in ["discover-desktop.jpg", "creator-mobile.jpg", "creator-desktop.jpg",
                 "access-desktop.jpg", "monetix-product-hero.png", "monetix-creator-mobile.png",
                 "monetix-creator-showcase.png", "logo.png"]:
        shutil.copy(ASSETS / name, PUBLIC / name)


def display_copy(text):
    # Correct an obvious source typo without changing its substantive message.
    return text.replace("REVENEU", "REVENUE").replace(
        "MONETIX.TAKE", "MONETIX. TAKE").replace("chat.One", "chat. One")


def split_copy(text):
    text = display_copy(text)
    # Undo accidentally joined source headings while retaining every word.
    text = text.replace("MONETIX. TAKE THE NEXT STEP TODAY!Contact",
                        "MONETIX.\nTAKE THE NEXT STEP TODAY!\nContact ")
    text = text.replace("MONETIX. TAKE THE NEXT STEP TODAY!Contact ",
                        "MONETIX.\nTAKE THE NEXT STEP TODAY!\nContact ")
    text = text.replace("chat. One Platform.", "chat.\nOne Platform.")
    return [s.strip() for s in text.split("\n") if s.strip()]


def pillar_parts(text):
    match = re.match(r"^([A-Z., &]+?)\s+(?=[A-Z][a-z])", text)
    if match:
        return match.group(1), text[match.end():].rstrip(" .") + "."
    return "", text


def is_heading(text):
    letters = [x for x in text if x.isalpha()]
    return bool(letters) and sum(x.isupper() for x in letters) / len(letters) > .90


def img_pdf(name, width, max_height):
    with Image.open(ASSETS / name) as image:
        ratio = image.height / image.width
    height = width * ratio
    if height > max_height:
        width *= max_height / height
        height = max_height
    return PdfImage(str(ASSETS / name), width, height, hAlign="CENTER")


def pdf_table(rows, width, styles):
    ncols = len(rows[0])
    cells = [[Paragraph(escape(cell), styles["table_head" if r == 0 else "table"])
              for cell in row] for r, row in enumerate(rows)]
    table = Table(cells, colWidths=[width / ncols] * ncols, hAlign="LEFT", repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor(GREEN)),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.HexColor(PALE), colors.white]),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("LINEBELOW", (0, 0), (-1, 0), .5, colors.HexColor(GREEN)),
        ("LINEBELOW", (0, 1), (-1, -1), .25, colors.HexColor("#CBDCD2")),
    ]))
    return table


def build_pdf(chapters):
    pdfmetrics.registerFont(TTFont("Monetix", str(FONT_DIR / "DejaVuSans.ttf")))
    pdfmetrics.registerFont(TTFont("MonetixBold", str(FONT_DIR / "DejaVuSans-Bold.ttf")))
    pdfmetrics.registerFontFamily("Monetix", normal="Monetix", bold="MonetixBold",
                                  italic="Monetix", boldItalic="MonetixBold")
    styles = {
        "body": ParagraphStyle("body", fontName="Monetix", fontSize=10.5, leading=15.4,
                              textColor=colors.HexColor(INK), spaceAfter=9),
        "heading": ParagraphStyle("heading", fontName="MonetixBold", fontSize=12, leading=16,
                                 textColor=colors.HexColor(GREEN), spaceBefore=10, spaceAfter=7,
                                 keepWithNext=True),
        "chapter": ParagraphStyle("chapter", fontName="MonetixBold", fontSize=23, leading=28,
                                 textColor=colors.HexColor(GREEN), spaceAfter=18),
        "caption": ParagraphStyle("caption", fontName="Monetix", fontSize=8.3, leading=11.8,
                                 textColor=colors.HexColor(MUTED), spaceBefore=7, spaceAfter=13),
        "table": ParagraphStyle("table", fontName="Monetix", fontSize=10.3, leading=14,
                               textColor=colors.HexColor(INK)),
        "table_head": ParagraphStyle("table_head", fontName="MonetixBold", fontSize=10, leading=14,
                                    textColor=colors.white),
    }
    width = A4[0] - 92
    story = [Spacer(1, 16), img_pdf("logo.png", 205, 62), Spacer(1, 27)]
    story += [
        Paragraph("Turn Your Audience<br/>into Revenue",
                  ParagraphStyle("cover", fontName="MonetixBold", fontSize=34, leading=40,
                                 textColor=colors.HexColor(GREEN), spaceAfter=12)),
        Paragraph("BUSINESS OVERVIEW · RADIO, TV & CONTENT CREATORS", styles["caption"]),
        Spacer(1, 18), img_pdf("monetix-product-hero.png", width, 335),
        Spacer(1, 18),
        Paragraph("Engage Your Audience. Monetize Your Content. Grow Your Business.", styles["heading"]),
        Paragraph("A complete introduction to MONETIX, with genuine product images and the full "
                  "six-section business overview.", styles["body"]),
        Paragraph("Source: supplied October 2026 business overview. Product images captured from "
                  "the current Monetix application preview, 2 November 2026.", styles["caption"]),
        PageBreak(),
    ]
    figure_names = ["monetix-product-hero.png", "access-desktop.jpg", "monetix-creator-showcase.png",
                    "discover-desktop.jpg", None, "creator-desktop.jpg"]
    figure_caps = [
        "Actual Monetix discovery page and EFM creator profile, presented in device frames.",
        "Actual Monetix account-access screen. Seven-day trial shown; this is not a completed payment.",
        "Actual EFM creator profile on desktop and phone, with radio, TV and social-channel entries.",
        "Actual Monetix discovery experience with creators, content categories and in-app viewing.",
        None,
        "Actual EFM creator page. Provider connections and playback availability depend on authorization and rights.",
    ]
    for number, chapter in enumerate(chapters):
        title = re.sub(r"^0[1-6]\s*[•|]\s*", "", chapter["title"])
        story.append(Paragraph(f"{number+1:02d} / {escape(title)}", styles["chapter"]))
        if figure_names[number]:
            story += [img_pdf(figure_names[number], width, 168),
                      Paragraph(figure_caps[number], styles["caption"])]
        for block in chapter["blocks"]:
            if block["type"] == "table":
                if number == 0:
                    for cell in block["rows"][0]:
                        label, body = pillar_parts(cell)
                        story.append(Paragraph(escape(label), styles["heading"]))
                        for text in split_copy(body):
                            story.append(Paragraph(escape(text), styles["body"]))
                    continue
                story += [pdf_table(block["rows"], width, styles), Spacer(1, 10)]
                caveat = ("Illustrative gross monthly revenue in USD: members × assumed monthly payment. "
                          "Not actual platform prices, a forecast or guaranteed earnings. Costs, taxes, fees, "
                          "content rights and revenue sharing are not deducted."
                          if number == 1 else
                          "Illustrative activity only—not actual Monetix results. Sessions, play starts and "
                          "free-content views are different events; they must not be added as unique people.")
                story.append(Paragraph(caveat, styles["caption"]))
            else:
                for text in split_copy(block["text"]):
                    style = styles["heading"] if is_heading(text) else styles["body"]
                    story.append(Paragraph(escape(text), style))
        story.append(PageBreak())
    story.extend([
        Paragraph("Product images & service availability", styles["chapter"]),
        Paragraph("The visual material in this edition is taken from the working Monetix application "
                  "preview—not a fabricated dashboard or customer testimonial. Device frames are designed "
                  "compositions around the original screenshots.", styles["body"]),
        img_pdf("monetix-creator-showcase.png", width, 225),
        Paragraph("EFM creator experience: desktop and mobile views.", styles["caption"]),
        Paragraph("WHAT THE PRODUCT IMAGES SHOW", styles["heading"]),
        Paragraph("Creator discovery, an EFM creator profile, radio and TV entries, social-channel links, "
                  "published work, mobile navigation and the seven-day account trial.", styles["body"]),
        Paragraph("WHAT STILL REQUIRES SETUP", styles["heading"]),
        Paragraph("Available features vary by market and account. Broadcast feeds, legal import and playback "
                  "rights, memberships, payment providers, audience reporting and messaging need appropriate "
                  "configuration and provider approval. A visible channel link does not prove a completed "
                  "social authorization or permission to embed every item.", styles["body"]),
        Paragraph("WhatsApp administration needs sending authorization and an approved admin template. "
                  "SMS is not currently active in this deployment. These services are included in the business "
                  "offer, not presented as universally live.", styles["body"]),
        Paragraph("SOURCE PRESERVATION", styles["heading"]),
        Paragraph("All six source sections, substantive paragraphs, benefit lists, member-journey stages "
                  "and every row of both example tables are retained. Obsolete stock-photo captions and "
                  "orphan punctuation were removed when their images were replaced. The final “REVENEU” "
                  "typographical error is corrected to “REVENUE”.", styles["body"]),
    ])
    target = OUT / "Monetix-Business-Overview.pdf"
    def footer(canvas, doc):
        canvas.saveState()
        w, h = A4
        canvas.setFillColor(colors.HexColor(GREEN))
        canvas.rect(0, h - 8, w, 8, fill=1, stroke=0)
        canvas.setStrokeColor(colors.HexColor("#CBDCD2"))
        canvas.line(46, 38, w-46, 38)
        canvas.setFont("Monetix", 8)
        canvas.setFillColor(colors.HexColor(MUTED))
        canvas.drawString(46, 24, "MONETIX  |  Create. Connect. Earn.")
        canvas.drawRightString(w-46, 24, str(doc.page))
        canvas.restoreState()
    doc = SimpleDocTemplate(str(target), pagesize=A4, rightMargin=46, leftMargin=46,
                            topMargin=40, bottomMargin=54, title="Monetix — Business Overview",
                            author="Monetix", allowSplitting=1)
    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return target


def shade(cell, fill):
    tcPr = cell._tc.get_or_add_tcPr()
    value = OxmlElement("w:shd")
    value.set(qn("w:fill"), fill.lstrip("#"))
    tcPr.append(value)


def build_word(chapters):
    doc = Document()
    section = doc.sections[0]
    section.page_width, section.page_height = Inches(8.27), Inches(11.69)
    section.top_margin, section.bottom_margin = Inches(.6), Inches(.65)
    section.left_margin, section.right_margin = Inches(.65), Inches(.65)
    normal = doc.styles["Normal"]
    normal.font.name = "Aptos"
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = RGBColor.from_string("153C30")
    normal.paragraph_format.space_after = Pt(8)
    normal.paragraph_format.line_spacing = 1.12
    for name, size in [("Title", 34), ("Heading 1", 23), ("Heading 2", 12)]:
        st = doc.styles[name]
        st.font.name = "Aptos Display" if size > 20 else "Aptos"
        st.font.size = Pt(size)
        st.font.bold = True
        st.font.color.rgb = RGBColor.from_string("0D3D2F")
    doc.core_properties.title = "Monetix — Business Overview"
    doc.core_properties.author = "Monetix"
    header = section.header.paragraphs[0]
    header.text = "MONETIX  /  BUSINESS OVERVIEW"
    header.runs[0].font.size = Pt(8)
    header.runs[0].font.color.rgb = RGBColor.from_string("526A60")
    footer = section.footer.paragraphs[0]
    footer.text = "MONETIX  |  Create. Connect. Earn.                                           "
    fld = OxmlElement("w:fldSimple")
    fld.set(qn("w:instr"), "PAGE")
    footer._p.append(fld)
    footer.runs[0].font.size = Pt(8)
    doc.add_picture(str(ASSETS / "logo.png"), width=Inches(2.6))
    doc.add_paragraph("Turn Your Audience\ninto Revenue", "Title")
    doc.add_paragraph("BUSINESS OVERVIEW · RADIO, TV & CONTENT CREATORS", "Subtitle")
    doc.add_picture(str(ASSETS / "monetix-product-hero.png"), width=Inches(6.9))
    doc.add_paragraph("Engage Your Audience. Monetize Your Content. Grow Your Business.", "Heading 2")
    doc.add_paragraph("A complete introduction to MONETIX, with genuine product images and the full "
                      "six-section business overview.")
    doc.add_paragraph("Source: supplied October 2026 overview. Product images: Monetix application "
                      "preview, 2 November 2026.", "Caption")
    figures = ["monetix-product-hero.png", "access-desktop.jpg", "monetix-creator-showcase.png",
               "discover-desktop.jpg", None, "creator-desktop.jpg"]
    for number, chapter in enumerate(chapters):
        doc.add_page_break()
        title = re.sub(r"^0[1-6]\s*[•|]\s*", "", chapter["title"])
        doc.add_heading(f"{number+1:02d} / {title}", 1)
        if figures[number]:
            with Image.open(ASSETS / figures[number]) as image:
                height = min(2.15, 6.9*image.height/image.width)
                width = height*image.width/image.height
            doc.add_picture(str(ASSETS / figures[number]), width=Inches(width), height=Inches(height))
            doc.add_paragraph("Actual Monetix application preview. Device frames are a designed composition; "
                              "screens and displayed content are genuine.", "Caption")
        for block in chapter["blocks"]:
            if block["type"] == "table":
                if number == 0:
                    for cell in block["rows"][0]:
                        label, body = pillar_parts(cell)
                        doc.add_heading(label, 2)
                        for text in split_copy(body):
                            doc.add_paragraph(text)
                    continue
                table = doc.add_table(rows=0, cols=len(block["rows"][0]))
                table.autofit = False
                for i, row in enumerate(block["rows"]):
                    cells = table.add_row().cells
                    for j, value in enumerate(row):
                        cells[j].text = value
                        shade(cells[j], GREEN if i == 0 else PALE if i % 2 else "#FFFFFF")
                        for p in cells[j].paragraphs:
                            p.paragraph_format.space_after = Pt(5)
                            p.paragraph_format.space_before = Pt(5)
                            for r in p.runs:
                                r.font.size = Pt(10)
                                r.font.bold = i == 0
                                if i == 0:
                                    r.font.color.rgb = RGBColor(255, 255, 255)
                    pr = table.rows[-1]._tr.get_or_add_trPr()
                    pr.append(OxmlElement("w:cantSplit"))
                    if i == 0:
                        pr.append(OxmlElement("w:tblHeader"))
                note = ("Illustrative gross monthly revenue in USD—not actual prices, a forecast or guaranteed "
                        "earnings. Costs, taxes, fees, rights and revenue sharing are not deducted."
                        if number == 1 else "Illustrative activity, not actual Monetix results. These event types "
                        "are not additive unique audiences.")
                doc.add_paragraph(note, "Caption")
            else:
                for text in split_copy(block["text"]):
                    doc.add_paragraph(text, "Heading 2" if is_heading(text) else "Normal")
    doc.add_page_break()
    doc.add_heading("Product images & service availability", 1)
    doc.add_picture(str(ASSETS / "monetix-creator-showcase.png"), width=Inches(6.9))
    doc.add_paragraph("Actual EFM creator experience on desktop and mobile.", "Caption")
    doc.add_heading("What the product images show", 2)
    doc.add_paragraph("Creator discovery, an EFM creator profile, radio and TV entries, social-channel links, "
                      "published work, mobile navigation and the seven-day account trial. Screenshots are "
                      "from the current application preview, not a fabricated dashboard or testimonial.")
    doc.add_heading("What still requires setup", 2)
    doc.add_paragraph("Broadcast feeds, legal import and playback rights, memberships, payment providers, "
                      "audience reporting and messaging require appropriate configuration and provider "
                      "approval. Availability varies by market and account. A channel link does not prove "
                      "a completed authorization or permission to embed every item.")
    doc.add_paragraph("WhatsApp administration needs sending authorization and an approved admin template. "
                      "SMS is not currently active in this deployment. These are business-offer capabilities, "
                      "not a claim that every service is universally live.")
    doc.add_heading("Source preservation", 2)
    doc.add_paragraph("All six sections, substantive paragraphs, benefit lists, member-journey stages and "
                      "every row of both example tables are retained. Stock-photo captions and orphan "
                      "punctuation were removed with their images. The final “REVENEU” typo is corrected "
                      "to “REVENUE”.")
    target = OUT / "Monetix-Business-Overview.docx"
    doc.save(target)
    return target


def verify(chapters, docx_path, pdf_path):
    word = Document(docx_path)
    word_text = "\n".join(p.text for p in word.paragraphs)
    pdf = fitz.open(pdf_path)
    pdf_text = "\n".join(p.get_text() for p in pdf)
    def normalized(s):
        return re.sub(r"[^a-z0-9$]", "", display_copy(s).lower())
    missing = []
    for chapter in chapters:
        for block in chapter["blocks"]:
            if block["type"] == "p":
                value = normalized(block["text"])
                for kind, actual in [("Word", word_text), ("PDF", pdf_text)]:
                    if value not in normalized(actual):
                        missing.append({"format": kind, "text": block["text"]})
    source_tables = [b["rows"] for ch in chapters[1:] for b in ch["blocks"] if b["type"] == "table"]
    actual_tables = [[[text_normalize(c.text) for c in r.cells] for r in t.rows] for t in word.tables]
    assert source_tables == actual_tables, "A Word table differs from the source."
    for rows in source_tables:
        for row in rows:
            for cell in row:
                assert normalized(cell) in normalized(pdf_text), f"Missing PDF table cell: {cell}"
    for block in chapters[0]["blocks"]:
        if block["type"] == "table":
            for cell in block["rows"][0]:
                assert normalized(cell) in normalized(word_text), "Missing Word feature pillar"
                assert normalized(cell) in normalized(pdf_text), "Missing PDF feature pillar"
    assert not missing, f"Source content missing: {missing}"
    report = {"source_sections": len(chapters), "source_tables": len(source_tables),
              "substantive_paragraphs": sum(b["type"] == "p" for c in chapters for b in c["blocks"]),
              "word_tables_exact_match": True, "all_source_paragraphs_present_in_word_and_pdf": True,
              "pdf_pages": len(pdf), "missing": missing}
    (OUT / "content-verification.json").write_text(json.dumps(report, indent=2))
    # A compact contact sheet for visual review of every PDF page.
    thumbs = []
    for page in pdf:
        pix = page.get_pixmap(matrix=fitz.Matrix(.5, .5))
        thumbs.append(Image.open(BytesIO(pix.tobytes("png"))).convert("RGB"))
    sheet = Image.new("RGB", (4*320, ((len(thumbs)+3)//4)*455), "#D9E6DE")
    d = ImageDraw.Draw(sheet)
    for i, thumb in enumerate(thumbs):
        xy = ((i%4)*320+10, (i//4)*455+10)
        sheet.paste(ImageOps.contain(thumb, (300, 420)), xy)
        d.text((xy[0], xy[1]+422), f"PAGE {i+1}", font=font(13, True), fill=GREEN)
    sheet.save(OUT / "pdf-review.jpg", quality=90)
    print(json.dumps(report, indent=2))


def main():
    chapters, skipped = extract_source()
    make_product_images()
    (OUT / "source-content.json").write_text(json.dumps({"chapters": chapters, "removed_image_captions": skipped},
                                                     ensure_ascii=False, indent=2))
    pdf_path = build_pdf(chapters)
    docx_path = build_word(chapters)
    verify(chapters, docx_path, pdf_path)
    print("Created:", pdf_path, docx_path)


if __name__ == "__main__":
    main()
