"""Seven-page Monetix member, creator and monthly revenue guide."""
from pathlib import Path
from io import BytesIO
from PIL import Image, ImageOps
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.platypus import Paragraph
from reportlab.lib.styles import ParagraphStyle
import fitz

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "generated-artifacts/monetix-creator-guide"
OUT.mkdir(parents=True, exist_ok=True)
PDF = OUT / "Monetix_Member_Creator_Guide.pdf"
W, H = 595.276, 841.89
BG, PANEL, MINT, WHITE, SOFT = "#073D2E", "#12513F", "#B3EDCA", "#FFFFFF", "#DDEDE4"
FONT = "/usr/share/fonts/truetype/dejavu"
for key, name in [("Body", "DejaVuSans.ttf"), ("Bold", "DejaVuSans-Bold.ttf")]:
    pdfmetrics.registerFont(TTFont(key, f"{FONT}/{name}"))
c = canvas.Canvas(str(PDF), pagesize=(W, H))
c.setTitle("Monetix — Member & Creator Guide")
c.setAuthor("Monetix | BESOFT & DM BRODCUST")
page_no = 0

def text(s, x, y, width=507, size=11, color=WHITE, bold=False):
    p = Paragraph(s, ParagraphStyle("p", fontName="Bold" if bold else "Body",
        fontSize=size, leading=size*1.42, textColor=HexColor(color)))
    _, height = p.wrap(width, 1000)
    if y + height > 790:
        raise ValueError(f"Page {page_no} text overflow: {s[:60]}")
    p.drawOn(c, x, H-y-height)
    return y+height

def panel(x, y, width, height):
    c.setFillColor(HexColor(PANEL))
    c.roundRect(x, H-y-height, width, height, 14, fill=1, stroke=0)

def photo(name, y, height=245, product=False):
    path = ROOT / (f"generated-artifacts/monetix-business/assets/{name}.jpg" if product
                   else f"generated-artifacts/qtone-creator-guide/{name}.jpg")
    im = Image.open(path).convert("RGB")
    if product:
        im.thumbnail((1521, int(height*3)), Image.Resampling.LANCZOS)
        bg = Image.new("RGB", (1521, int(height*3)), "#EAF4ED")
        bg.paste(im, ((bg.width-im.width)//2, (bg.height-im.height)//2))
        im = bg
    else:
        im = ImageOps.fit(im, (1521, int(height*3)), method=Image.Resampling.LANCZOS)
    b = BytesIO()
    im.save(b, format="JPEG", quality=88)
    b.seek(0)
    c.drawImage(ImageReader(b), 44, H-y-height, 507, height)
    text("PRODUCT SCREENSHOT · interface may change" if product else "AI-GENERATED ILLUSTRATION · not a customer testimonial",
         44, y+height+5, size=7, color=SOFT)

def start(section, title, subtitle):
    global page_no
    page_no += 1
    c.setFillColor(HexColor(BG)); c.rect(0,0,W,H,fill=1,stroke=0)
    text("M O N E T I X", 44, 27, size=13, bold=True)
    text(section.upper(), 330, 31, width=225, size=8, color=MINT)
    c.setStrokeColor(HexColor("#39765F")); c.line(44,H-61,W-44,H-61)
    y = text(title, 44, 82, size=27, bold=True)
    text(subtitle, 44, y+12, size=11, color=SOFT)

def steps(items, y, size=11):
    for n, (title, description) in enumerate(items, 1):
        text(f"{n:02}", 45, y, width=32, size=17, color=MINT, bold=True)
        bottom = text(title, 85, y, width=459, size=size+1, bold=True)
        bottom = text(description, 85, bottom+5, width=459, size=size, color=SOFT)
        y = bottom+18
    return y

def end(shot):
    c.setStrokeColor(HexColor("#39765F")); c.line(44,42,W-44,42)
    c.setFont("Body",6.7); c.setFillColor(HexColor(SOFT))
    c.drawString(44,32,shot)
    # Footer drawn directly because it is deliberately outside body bounds.
    c.setFont("Body",8); c.setFillColor(HexColor(SOFT))
    c.drawRightString(W-44,25,f"{page_no} / 7")
    c.showPage()

# 1 — promise and honest scope
start("Member & creator guide", "Your audience.<br/>A shared opportunity.",
      "A practical guide to joining Monetix, enjoying creators and receiving transparent monthly rewards.")
photo("member", 208, 260)
text("One platform. Two connected journeys.",44,503,size=19,bold=True)
text("Members pay for 30-day access and discover creators, video, radio and available connected content. "
     "Creators publish and connect their channels, track qualified visits and receive a proportional share of the monthly Creator Fund.",
     44,543,size=12)
panel(44,645,507,106)
text("50% Creator Fund · 25% BESOFT · 25% DM",62,663,width=467,size=16,color=MINT,bold=True)
text("Collections are held at least 30 days. An administrator reviews the monthly statement and records actual manual transfers. "
     "No fixed pay per view and no guaranteed earnings.",62,698,width=467,size=10.5)
end("FILM OPENING · Member with phone → creator at a computer. Product story, not an earnings guarantee.")

# 2 — member registration/payment
start("01 / Become a member", "Join. Pay. Explore.",
      "Choose the payment option available for your country. A confirmed payment unlocks 30 days.")
photo("access-desktop",198,200,True)
steps([
    ("Create or sign in to your account", "Use the platform’s verification steps and your own phone number. Choose a username and complete the required profile details."),
    ("Choose your payment", "Rwanda: 1,500 RWF with Besoft Mobile Money. Tanzania: 500 TZS with Besoft Mobile Money. Card (Stripe) or PayPal: €0.50 for one 30-day access period."),
    ("Confirm and start watching", "Approve Mobile Money on your phone or finish the secure card/PayPal checkout. Wait for confirmed payment; a pending request is not active access. No automatic renewal."),
],436,size=10.8)
end("FILM 00:00–00:50 · Member completes account and checkout on a phone. Never display card details or OTPs.")

# 3 — discovery/views
start("02 / Enjoy your creators", "Every eligible visit counts.",
      "Explore profiles, channels, posts and videos with active paid Monetix access.")
photo("discover-desktop",197,215,True)
steps([
    ("Select a creator or browse the feed", "Open a creator’s profile, a listed social channel, a post or a video inside Monetix. Available live content remains subject to broadcaster and platform permissions."),
    ("One target, one eligible visit", "The first verified open or click qualifies immediately. The same member and target can qualify only once every 30 days. Opening and starting the same video do not earn two rewards."),
    ("Real members, fair rewards", "Self-visits, administrator activity, bots, unpaid activity and repeats are excluded. Monetix records eligible in-app actions, not hidden clicks inside external websites or external social-media statistics."),
],449,size=10.6)
end("FILM 00:50–01:15 · A member opens a creator’s post; one eligible visit appears. The viewer is not paid.")

# 4 — creator onboarding
start("03 / Create and connect", "Build your creator home.",
      "Use a computer for setup and reporting; check the result on your phone.")
photo("connect",195,225)
steps([
    ("Create your creator profile", "Add a clear name, profile image, description and country. Publish only content you own or have permission to share."),
    ("Connect your channels", "Add YouTube, Facebook, TikTok, Instagram, X, a website or other supported channels. Complete any official account authorization. Some platforms require app approval or allow only individual post embeds."),
    ("Publish and check your payout details", "Import supported public posts or publish your own work. Check the phone presentation. Supply and verify the payout information required by the platform before receiving money."),
],458,size=10.8)
end("FILM 01:15–01:50 · Creator on PC links channels, publishes a post, then checks the phone view.")

# 5 — math
start("04 / Understand your earnings", "A clear formula.<br/>Not a fixed rate.",
      "The same qualified-visit principle as QTONE, with Monetix’s own monthly funding and hold.")
panel(44,219,507,103)
text("Your monthly share =",62,235,size=15,bold=True)
text("Your qualified visits ÷ all eligible Monetix visits<br/>× the relevant monthly Creator Fund",62,268,width=467,size=15,color=MINT,bold=True)
panel(44,339,507,167)
text("ILLUSTRATION — NOT A GUARANTEE",62,356,size=9,color=MINT,bold=True)
text("€2,000 confirmed collections",62,383,size=19,bold=True)
text("Creator Fund €1,000 · BESOFT €500 · DM €500",62,419,width=467,size=12)
text("Your 5,000 visits ÷ total 25,000 × €1,000 = <b>€200</b>",62,455,width=467,size=13)
text("Reporting stays separated by collection country and currency. Each relevant fund uses the eligible Monetix creator visit totals. "
     "Rounding preserves the complete fund. If there are no eligible visits, the creator portion remains held; it is not paid to a company.",
     44,536,size=11.7)
text("Your estimate may change until the month is approved. A calculated balance is not proof that cash has arrived. "
     "Refunds, disputed transactions and prior allocations require reconciliation before any further distribution.",
     44,640,size=11.7,color=SOFT)
end("FILM 01:50–02:30 · Creator sees a worked example. Keep “illustrative” and the formula visible.")

# 6 — creator payout
start("05 / Review and receive", "Know what is held.<br/>Know what is paid.",
      "Creator Studio gives you a monthly earnings statement instead of an instant withdrawal promise.")
photo("cashout",211,216)
steps([
    ("Open Studio → Income", "Select the month. Review qualified visits, your allocated earnings, paid amounts and the remaining balance in each currency."),
    ("Wait for the hold and monthly review", "A month must close and its latest collected payment must be at least 30 days old. For example, collections received at month-end do not become payable the next day."),
    ("Receive a documented manual transfer", "After approval, the administrator sends the agreed payment externally and records its transaction reference and supporting evidence. Only then is it shown as paid. The remaining balance stays outstanding."),
],466,size=10.6)
end("FILM 02:30–03:00 · Creator checks monthly statement on PC/phone; show a transfer only as a labelled example.")

# 7 — admin/transparency/checklist
start("06 / Monthly transparency", "One statement.<br/>Every recipient.",
      "BESOFT administers collection and reporting. DM BRODCUST remains a separate business recipient.")
steps([
    ("Check the complete monthly report", "Review collections by country, payment method and currency; video and other received revenue; original payment references and any pending transactions."),
    ("Review 50% / 25% / 25%", "Confirm Creator Fund, BESOFT and DM entitlements separately, even where accounts share an owner. Do not combine different currencies or assume an exchange quote is a completed transfer."),
    ("Approve only after the 30-day hold", "The approved statement is frozen. A changed collection or overlapping historical allocation blocks further payment until reconciled. Pending payments never fund the split."),
    ("Execute and record the real payment", "Transfer outside Monetix, then record the exact amount, unique reference and evidence note. Record partial payments separately; never mark an unpaid allocation as paid."),
    ("Keep a statement for everyone", "Download monthly CSV statements. Creators see their own income and payment history; administrators retain the complete ledger and audit records."),
],218,size=11)
text("Member checklist: account → confirmed payment → creator discovery.<br/>"
     "Creator checklist: profile → channels → eligible visits → monthly statement → documented payout.",
     44,695,size=11.2,color=MINT,bold=True)
end("SHARE THIS GUIDE · 7 pages · Same story as the Monetix member & creator video. No income is guaranteed.")
c.save()
doc = fitz.open(PDF)
assert len(doc) == 7
for page in doc:
    assert len(page.get_text().strip()) > 200
doc[4].get_pixmap(matrix=fitz.Matrix(1.2,1.2)).save(OUT/"formula-page.png")
print(f"{PDF.relative_to(ROOT)} | {len(doc)} pages")
