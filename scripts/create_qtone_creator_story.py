"""Build the QTONE illustrated member/creator guide and production script."""
from pathlib import Path
from html import escape
import json
from io import BytesIO

from PIL import Image, ImageOps
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor, Color
from reportlab.lib.utils import ImageReader
from reportlab.platypus import Paragraph
from reportlab.lib.styles import ParagraphStyle

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "generated-artifacts/qtone-creator-guide"
OUT.mkdir(parents=True, exist_ok=True)
W, H = 595.276, 841.89
BG, PANEL, LINE = "#28170F", "#3C281E", "#735844"
WHITE, SOFT, GOLD = "#FFFFFF", "#EADFD5", "#E4C78E"
FONT = "/usr/share/fonts/truetype/dejavu"
pdfmetrics.registerFont(TTFont("Body", f"{FONT}/DejaVuSans.ttf"))
pdfmetrics.registerFont(TTFont("Bold", f"{FONT}/DejaVuSans-Bold.ttf"))
pdfmetrics.registerFont(TTFont("Display", f"{FONT}/DejaVuSerif.ttf"))
PDF = OUT / "QTONE_Member_Creator_Guide_and_Advertising_Script.pdf"
c = canvas.Canvas(str(PDF), pagesize=(W, H))
c.setTitle("QTONE — From everyday payments to creator possibilities")
c.setAuthor("QTONE | Rwanda outreach: SIGA ART RWANDA LTD")
c.setSubject("Illustrated member and creator guide, six-scene advertising storyboard and 180-second film script")
page_no = 0
text_bounds = []


def rect(x, y, w, h, fill=PANEL, radius=12, stroke=None):
    c.setFillColor(HexColor(fill))
    c.setStrokeColor(HexColor(stroke or fill))
    c.roundRect(x, H-y-h, w, h, radius, fill=1, stroke=int(bool(stroke)))


def text(s, x, y, width=507, size=11, color=WHITE, font="Body", leading=None):
    style = ParagraphStyle("p", fontName=font, fontSize=size,
                           leading=leading or size*1.44, textColor=HexColor(color))
    p = Paragraph(s, style)
    _, h = p.wrap(width, 1000)
    if y+h > H-39:
        raise ValueError(f"Text overflows page {page_no}: {s[:90]}, bottom={y+h}")
    p.drawOn(c, x, H-y-h)
    text_bounds.append((page_no, y, y+h, s[:60]))
    return y+h


def photo(name, x, y, w, h, shade=False):
    path = OUT / f"{name}.jpg"
    im = ImageOps.fit(Image.open(path).convert("RGB"), (round(w*2.5), round(h*2.5)),
                      method=Image.Resampling.LANCZOS)
    data = BytesIO()
    im.save(data, format="JPEG", quality=90, optimize=True)
    data.seek(0)
    c.saveState()
    p = c.beginPath()
    p.rect(x, H-y-h, w, h)
    c.clipPath(p, stroke=0, fill=0)
    c.drawImage(ImageReader(data), x, H-y-h, w, h, mask="auto")
    if shade:
        c.setFillColor(Color(0.08, 0.04, 0.025, alpha=.38))
        c.rect(x, H-y-h, w, h, fill=1, stroke=0)
    c.restoreState()


def start(section, title=None, subtitle=None):
    global page_no
    page_no += 1
    c.setFillColor(HexColor(BG))
    c.rect(0, 0, W, H, fill=1, stroke=0)
    logo = ROOT / "artifacts/qtone/public/qtone-mark.jpeg"
    c.drawImage(str(logo), 40, H-56, 30, 30, mask="auto")
    text("Q T O N E", 81, 31, 180, 12, WHITE, "Bold")
    text(section.upper(), 333, 34, 220, 7.7, GOLD)
    c.setStrokeColor(HexColor(LINE))
    c.line(40, H-69, W-40, H-69)
    if title:
        y = text(title, 44, 91, 507, 27, WHITE, "Display", 33)
        if subtitle:
            text(subtitle, 44, y+13, 507, 10.8, SOFT)


def end(note="Illustrated guide • QTONE Rwanda"):
    c.setStrokeColor(HexColor(LINE))
    c.line(44, 36, W-44, 36)
    c.setFont("Body", 7)
    c.setFillColor(HexColor(SOFT))
    c.drawString(44, 23, note)
    c.drawRightString(W-44, 23, f"{page_no:02d}")
    c.showPage()


def steps(items, x=44, y=220, width=507, gap=15, size=10.5):
    for i, (title, body) in enumerate(items, 1):
        rect(x, y+1, 25, 25, "#5E422B", 8)
        text(str(i).zfill(2), x+5, y+6, 20, 9, WHITE, "Bold")
        text(title, x+39, y, width-39, size+1, WHITE, "Bold")
        yy = text(body, x+39, y+23, width-39, size, SOFT)
        y = yy + gap
    return y


def callout(label, body, y, h=85):
    rect(44, y, 507, h, PANEL, 13, LINE)
    text(label.upper(), 61, y+14, 472, 8.3, GOLD, "Bold")
    text(body, 61, y+34, 472, 10.2, WHITE)


SCENES = [
    dict(n=1, time="00:00–00:20", name="member", title="One phone. A new beginning.",
         shot="Medium close-up → over-the-shoulder phone detail",
         overlay="Your everyday payment. A new way to connect.",
         vo="What if your everyday payment could connect you to the creators you love? Meet Aline. She opens QTONE, registers or signs in, completes the verification shown and chooses her username. Her journey starts with something she already needs.",
         actions=[
             ("Open QTONE", "Choose Sign in or the account option shown. Complete the phone or email verification offered."),
             ("Set up your profile", "Use your verified account and choose your username when prompted. Keep your account details safe.")],
         director="Open on an expressive face and phone action, not a long logo animation. Show each tap as a short, legible screen insert. Never expose a real OTP or PIN."),
    dict(n=2, time="00:20–00:50", name="cashback", title="Pay for a need. Enjoy a little back.",
         shot="Phone payment insert → close-up reaction",
         overlay="Airtime example: RWF 5,000 → RWF 50 cashback",
         vo="Aline chooses Utilities, selects airtime and enters the recipient number. She checks the amount and confirms the recipient details when shown. She selects her payment method and approves the Mobile Money prompt on her phone. After payment and delivery are confirmed, she checks her receipt, access and cashback. On this illustrative five-thousand-franc airtime purchase, one percent is fifty francs.",
         actions=[
             ("Choose and check", "Select service, recipient and amount. Confirm the registered name where required. Never approve details that do not match."),
             ("Approve, then verify", "Approve the payment on your phone. Check service delivery and the transaction record. Cashback is complete only after its credit is confirmed.")],
         director="Use a demo phone number. Show cashback as credited only with verified evidence in a real recording; otherwise keep the visible DEMONSTRATION label."),
    dict(n=3, time="00:50–01:15", name="enjoy", title="Discover the voices you love.",
         shot="Member enjoying phone content → creator-page insert",
         overlay="Active access. Real discovery. Eligible visits.",
         vo="With a successfully paid and delivered utility linked to her account, Aline receives thirty days of QTONE access. She chooses a creator, opens a channel and enjoys the available posts and videos. Eligible visits count immediately. The same member counts once for each page or item every thirty days. Members enjoy the content; creators receive the reward share.",
         actions=[
             ("Discover creators", "Open Discover and choose a creator or celebrity already listed on QTONE. Browse their available channels and posts."),
             ("Make an eligible visit", "Stay signed in with active access. A post open or video visit counts immediately; opening and playing that same item does not count twice.")],
         director="Use your own licensed creator content. Do not imply a celebrity partnership without consent. Native clicks hidden inside an external iframe cannot be measured."),
    dict(n=4, time="01:15–01:50", name="connect", title="Creators: bring your work together.",
         shot="Over-the-shoulder desktop workflow → phone profile preview",
         overlay="Create • Connect • Publish • Verify",
         vo="Now meet Eric, a creator. He signs in, chooses Get started and builds his profile with a name, photo, country and category. He adds the channels he owns, connects supported services and publishes or imports content where permissions allow. He checks the profile on his phone, then verifies his payout number. His work is easier to discover in one place.",
         actions=[
             ("Build and connect", "Create your profile. Add YouTube, Facebook, TikTok, Instagram, X or a website as available. Account connection and imports depend on provider approval and permissions."),
             ("Publish and prepare", "Use Create post for your work, confirm publishing rights and verify your payout number in creator settings. Review any verification fee before approving it.")],
         director="Show both desktop and phone. A link is not the same as a completed connection or imported feed. Never suggest every external site can be embedded."),
    dict(n=5, time="01:50–02:30", name="income", title="See the audience. Understand the income.",
         shot="Desktop dashboard insert → delighted creator reaction",
         overlay="RWF 1,200,000 • ILLUSTRATIVE EXAMPLE",
         vo="In his studio, Eric checks eligible visits, audience activity and available earnings. Rewards are not a fixed price for every view. His share depends on eligible visits and confirmed Creator Fund money. In an illustration, five thousand of twenty-five thousand eligible visits gives a twenty percent share. With six million francs available to distribute, that is one point two million francs. This is an example, not an income promise.",
         actions=[
             ("Read the dashboard", "Review eligible views, available funds, reserved requests and paid history. Current shares can change until the allocation is locked."),
             ("Know the formula", "Your eligible visits ÷ all eligible visits in the reward pool × distributable Creator Fund. Whole-franc rounding preserves the total pool.")],
         director="Keep ILLUSTRATIVE EXAMPLE on screen whenever RWF 1M+ appears. Do not present the designed demo dashboard as an actual creator balance or testimonial."),
    dict(n=6, time="02:30–03:00", name="cashout", title="Request. Confirm. Move forward.",
         shot="Cash-out phone insert → creator outside unbranded bank → end card",
         overlay="Verified wallet → approved request → confirmed credit",
         vo="Eric opens Cash out, enters an available whole-franc amount and submits his request. The administrator reviews it and authorises funding from the Creator Fund. Eric checks his verified Mobile Money wallet after the provider confirms the credit. If he wants, he can then use his wallet or bank provider to move the money to his bank, subject to their rules and fees. QTONE: buy what you need, enjoy who you love, and give your creativity a place to grow.",
         actions=[
             ("Request your available share", "Use a verified Rwanda payout number. Start at RWF 1 if you have an available whole-franc share. Administrator approval remains required."),
             ("Check the real credit", "A request is not payment. Confirm the credited wallet transaction. A later bank transfer is separate from QTONE’s Mobile Money cash-out.")],
         director="Do not show instant guaranteed approval or a fake bank balance. The bank scene represents optional personal money management after a confirmed payout."),
]


# 01 — Cover
start("Member + creator story")
photo("member", 0, 82, W, 400, True)
rect(31, 99, 316, 32, BG, 10)
text("ILLUSTRATED GUIDE + ADVERTISING SCRIPT", 45, 109, 300, 8.4, WHITE, "Bold")
text("Everyday needs.<br/>Extraordinary<br/>possibilities.", 43, 300, 505, 35, WHITE, "Display", 42)
text("A member’s phone. A creator’s ambition.", 44, 505, 507, 18, WHITE, "Bold")
text("How to join QTONE, pay for utilities, enjoy eligible cashback, discover creators, understand rewards and request a cash-out.", 44, 547, 501, 12.5, SOFT)
rect(44, 639, 507, 59, PANEL, 13, LINE)
text("READ IT AS A GUIDE. FILM IT AS A STORY.", 61, 654, 472, 11.8, GOLD, "Bold")
text("6 scenes  /  3-minute master film  /  Rwanda", 61, 675, 472, 9.2, SOFT)
text("Rwanda outreach: SIGA ART RWANDA LTD", 44, 721, 507, 10, WHITE, "Bold")
text("AI-generated cast photography and illustrative screens. No real customer testimonial, bank statement or income guarantee is implied.", 44, 744, 507, 8.6, SOFT)
end("QTONE • English edition • Creative and educational material")

# 02–07 — Full visual storyboard
for s in SCENES:
    start(f"Scene {s['n']:02d} / {s['time']}")
    photo(s["name"], 44, 87, 507, 235)
    rect(58, 99, 118, 25, BG, 7)
    text(s["time"]+"  /  "+str(s["n"]).zfill(2), 69, 106, 107, 8, WHITE, "Bold")
    title_size = min(24, 24*507/pdfmetrics.stringWidth(s["title"], "Display", 24))
    text(s["title"], 44, 341, 507, title_size, WHITE, "Display", 30)
    text(s["shot"], 44, 381, 507, 8.6, GOLD)
    rect(44, 406, 507, 137, PANEL, 12)
    text("VOICEOVER / EXACT SCRIPT", 60, 420, 474, 8.2, GOLD, "Bold")
    text(escape(s["vo"]), 60, 443, 474, 10.1, WHITE, leading=14.1)
    y = steps(s["actions"], y=562, gap=12, size=9.5)
    text("ON-SCREEN: "+escape(s["overlay"]), 44, y+1, 507, 8.5, GOLD, "Bold")
    text("FILMING NOTE: "+escape(s["director"]), 44, y+30, 507, 8.1, SOFT, leading=11.2)
    end("AI-generated storyboard photography • Demonstration, not a testimonial")

# 08 — Member quickstart
start("Member quickstart", "Your first QTONE purchase.", "A simple route from account setup to enjoying the creators you follow.")
steps([
    ("Register or sign in", "Open QTONE and use the sign-in option offered. Complete the verification shown. Set your username when prompted; keep your phone account and optional email up to date."),
    ("Choose Utilities", "Select airtime or another available utility. Enter the recipient’s number or service account and the value you need. Airtime can be sent to the recipient you specify."),
    ("Confirm the recipient", "Read the registered name and number where verification is required. If a required check fails, correct the details or retry; do not continue with an unverified recipient."),
    ("Choose how to pay", "Select an available payment option. Mobile Money may appear as Besoft Mobile Money or Mopay Mobile money. Besoft is the configured default; options depend on availability."),
    ("Approve securely", "Check the amount, then approve the provider’s payment prompt on your own phone. Never tell QTONE staff, creators or another person your Mobile Money PIN or OTP."),
    ("Receive and check", "Look for confirmed payment and service delivery. Keep your receipt or transaction reference. Where provided, use the SMS receipt link. Check cashback separately from service delivery."),
    ("Enjoy 30-day access", "Use the same signed-in account linked to the delivered utility. Return Home or Discover, choose a creator and open available content. A pending payment is not active access."),
], y=207, gap=15, size=9.8)
end("Member benefit: utility service + eligible cashback + active access; not pay for watching")

# 09 — Creator quickstart
start("Creator quickstart", "Your creator business, organised.", "Make your work discoverable, understand your audience and prepare your payout.")
steps([
    ("Create your account", "Register or sign in, complete verification, then choose Get started / Join QTONE. Use an account you control."),
    ("Complete your creator profile", "Add your display name, unique handle, profile image, country, category and a short introduction. Check the public preview on both your phone and computer."),
    ("Add your channels", "List the social pages and website you own. For supported services, use Connect and grant the permissions shown. Some providers need an approved account or app review."),
    ("Publish your work", "Use Create post to upload or publish permitted content. Import existing posts only when the supported connection and publishing rights allow it."),
    ("Verify your payout details", "Open creator payout settings and verify your own receiving number. Review the displayed verification charge, if any, before approving. Profile verification does not itself create income."),
    ("Invite real members", "Share your QTONE profile. Eligible members need active platform access; on QTONE this comes from a successfully paid and delivered utility linked to their account."),
    ("Track, request and reconcile", "Use Studio to review eligible visits, income and Cash out. Request only an available amount. Keep the request reference and confirm the real credit before treating the money as received."),
], y=207, gap=16, size=9.8)
end("Create only content you own or have permission to publish")

# 10 — Money explained, demo screen
start("Income explained", "What could RWF 1M+ look like?", "An illustrative calculation, not an actual creator balance or guaranteed result.")
rect(44, 201, 507, 237, "#1B100B", 17, LINE)
text("ILLUSTRATIVE DASHBOARD • NOT A LIVE ACCOUNT", 63, 217, 470, 8.7, GOLD, "Bold")
text("Creator’s share in this example", 63, 251, 470, 12, SOFT)
text("RWF 1,200,000", 63, 282, 470, 38, WHITE, "Bold", 44)
for x, label, value in [(63, "YOUR ELIGIBLE VISITS", "5,000"), (227, "ALL ELIGIBLE VISITS", "25,000"), (398, "YOUR SHARE", "20%")]:
    text(label, x, 359, 150, 7.7, GOLD, "Bold")
    text(value, x, 383, 150, 23, WHITE, "Bold")
text("The formula", 44, 461, 507, 19, WHITE, "Display")
text("5,000 ÷ 25,000 × RWF 6,000,000 = RWF 1,200,000", 44, 500, 507, 12.1, GOLD, "Bold")
text("The RWF 6,000,000 represents a hypothetical confirmed fund available to distribute after existing commitments. This example assumes all visits belong to the same eligible country and reward pool.", 44, 536, 507, 10.3, SOFT)
callout("What counts", "One eligible signed-in member visit per creator page, listed channel or individual item every 30 days. No watch-time minimum. Opening and playing the same item is one reward, not two.", 608, 99)
text("Self-visits, administrator activity, known bots, unpaid access and repeated visits inside the limit do not earn extra rewards. External platform impressions and hidden in-frame activity are not QTONE-measured views.", 44, 727, 507, 9.1, SOFT)
end("Earnings vary with eligible activity, confirmed funds, allocation and whole-RWF rounding")

# 11 — Cash-out guide
start("Cash-out explained", "From eligible visits to real money.", "The creator controls the request. Verification and administrator approval protect the fund.")
steps([
    ("Review Available", "Check Studio → Cash out. Rwanda creators can request an available whole-franc share starting at RWF 1. A tiny pool cannot pay the same franc to multiple creators."),
    ("Submit one request", "Use your verified Rwanda Mobile Money receiving number. Enter an amount within your available balance, then choose Request cash-out. Keep the request reference."),
    ("Lock the allocation fairly", "When a request needs current unallocated RWF funds, the system freezes proportional shares for all eligible creators together. The same fund cannot be allocated twice."),
    ("Administrator approves funding", "The administrator reviews the request and authorises the Creator Fund payment. The fund account owner approves the required Mobile Money debit. A request is not approval."),
    ("Track credit to your wallet", "Check the payout record and your receiving wallet. Requested, pending, processing or under review does not mean paid. Paid requires provider-confirmed credit."),
    ("Optional: move it to a bank", "After confirmed wallet credit, use your wallet or bank provider’s supported service if you want a bank transfer. This is outside QTONE’s current creator cash-out flow; separate fees and limits may apply."),
], y=207, gap=17, size=10.1)
callout("If something is pending", "Keep the reference and contact support from the relevant transaction. Do not create duplicate cash-out requests or assume a missing credit has failed. Provider evidence must resolve an uncertain payout.", 687, 95)
end("RWF and foreign-currency balances remain separate until an approved, evidenced conversion")

# 12 — Member benefits versus creator earnings
start("Two roles • one platform", "Know what each person receives.", "Clear expectations build trust before the first payment.")
rect(44, 201, 245, 269, PANEL, 13, LINE)
rect(306, 201, 245, 269, PANEL, 13, LINE)
text("MEMBER", 61, 221, 210, 9, GOLD, "Bold")
text("Buy. Enjoy. Discover.", 61, 253, 210, 17, WHITE, "Display")
text("• Receive the utility purchased.<br/><br/>• Get applicable service-specific cashback, after the credit is confirmed.<br/><br/>• Get 30-day access after successful payment and delivery.<br/><br/>• Discover available creators and content.", 61, 298, 209, 10.4, WHITE)
text("CREATOR", 323, 221, 210, 9, GOLD, "Bold")
text("Publish. Grow. Request.", 323, 253, 210, 17, WHITE, "Display")
text("• Build a public profile and list supported channels.<br/><br/>• Receive eligible visits from members.<br/><br/>• Earn a proportional share of confirmed Creator Fund money.<br/><br/>• Request available earnings through the approved cash-out process.", 323, 298, 209, 10.4, WHITE)
callout("Airtime cashback example", "At an applicable 1% rate, RWF 5,000 × 1% = RWF 50. Cashback is not the full purchase value, is not a reward for watching and must not be shown as paid before credit confirmation.", 498, 105)
callout("Where creator rewards come from", "Only confirmed Creator Fund contributions are distributable under the applicable service or subscription rules. Not every utility has the same split. Do not assume every purchase contributes an extra fixed 2%.", 624, 105)
text("The screen shown at checkout and the approved current service policy govern each transaction. Ordinary utility purchases do not guarantee any creator a particular income.", 44, 749, 507, 9, SOFT)
end("No fixed pay-per-view price • No guaranteed earnings • No payment simply for browsing")

# 13 — Editing brief
start("Production-ready plan", "A complete 180-second film.", "Keep every action legible. Use human reactions to connect the steps.")
y = 205
for s in SCENES:
    rect(44, y, 507, 62, PANEL, 9)
    text(s["time"], 57, y+13, 99, 9.2, GOLD, "Bold")
    text(s["title"], 165, y+10, 367, 11, WHITE, "Bold")
    text(s["shot"], 165, y+32, 367, 8.5, SOFT)
    y += 73
text("Recording approach", 44, 660, 507, 17, WHITE, "Display")
text("Film people in natural light. Capture the real app separately, then place licensed screen recordings into phone and desktop inserts. The photo stills here guide the scenes; they are not evidence of a completed payment.", 44, 694, 507, 10.2, SOFT)
text("Narration: warm, clear and unhurried. The six scene scripts total about three minutes when delivered at a comfortable pace; rehearse and trim pauses during the edit.", 44, 751, 507, 8.8, SOFT)
end("Full voiceover is supplied on each corresponding scene page")

# 14 — Production and trust checklist
start("Filming checklist", "Make it compelling. Keep it true.", "A practical brief for the filmmaker, presenter and editor.")
steps([
    ("Cast and locations", "Use consenting adult models: a member on a phone and a creator on a desktop and phone. Shoot in a recognisable Rwanda setting, home studio and unbranded bank exterior."),
    ("Screens and evidence", "Use a clearly marked demo account for invented figures. For genuine success claims, record actual payment, delivery, cashback and payout evidence with sensitive details hidden."),
    ("Captions and formats", "Create a 16:9 master and a 9:16 recut. Keep text and faces away from platform buttons. Use readable captions and hold screen details long enough to understand."),
    ("Music and sound", "Use a licensed, warm Afro-pop-inspired instrumental under the voice. Add restrained tap, notification and approval sounds. Never imply a provider credit with sound before confirmation."),
    ("Trust and consent", "Hide PINs, OTPs, account identifiers and other private data. Obtain model and creator-content permission. Do not imply celebrity, government or bank endorsement."),
], y=201, gap=15, size=9.8)
text("Three opening lines to test", 44, 627, 507, 18, WHITE, "Display")
text("A  “You needed airtime. What if it connected you to more?”<br/>B  “Your next favourite creator could be one tap away.”<br/>C  “Creators: your work deserves more than scattered links.”", 44, 663, 507, 10.1, WHITE)
text("Creative references: TikTok’s Creative best practices for performance ads and its Content quality standard for creator commercial content. The approach uses a clear early hook, visible product actions and honest demonstrations; no reach or conversion result is promised.", 44, 741, 507, 8.1, SOFT)
end("Use licensed assets and review current product/payment availability before publishing an ad")

# 15 — Closing invitation
start("The next step")
photo("income", 44, 88, 507, 300, True)
text("Your creativity.<br/>Their everyday moments.<br/>One place to connect.", 44, 418, 507, 29, WHITE, "Display", 37)
text("FOR MEMBERS", 44, 558, 235, 9, GOLD, "Bold")
text("Register. Buy a utility.<br/>Discover your creators.", 44, 585, 235, 15, WHITE, "Bold")
text("FOR CREATORS", 310, 558, 240, 9, GOLD, "Bold")
text("Build your profile.<br/>Connect. Publish. Grow.", 310, 585, 240, 15, WHITE, "Bold")
rect(44, 668, 507, 59, "#5E422B", 13)
text("Start your QTONE journey.", 63, 683, 469, 19, WHITE, "Bold")
text("Rwanda outreach: SIGA ART RWANDA LTD", 44, 749, 507, 10, SOFT)
end("Educational + creative concept • AI-generated models • Illustrative income only")
c.save()

# Preserve an editable, portable filming script without making a second app.
brief = [
    "# QTONE — Member & Creator Advertising Film",
    "",
    "## Overview",
    "- Format: 180-second master; 16:9 with a 9:16 recut.",
    "- Audience: adult members and creators in Rwanda.",
    "- Language: English; localise with a native Kinyarwanda reviewer before recording a translated edition.",
    "- Tone: welcoming, confident, human and financially accurate.",
    "- Cast: Aline (fictional member), Eric (fictional creator). Images are AI-generated advertising concepts.",
    "- Brand: chocolate backgrounds, white type, restrained gold accents.",
    "",
]
for s in SCENES:
    brief += [
        f"## Scene {s['n']} | {s['time']} | {s['title']}",
        f"- Camera: {s['shot']}",
        f"- Reference image: {s['name']}.jpg",
        f"- On-screen text: {s['overlay']}",
        f"- Voiceover: {s['vo']}",
        f"- Production note: {s['director']}", "",
    ]
brief += [
    "## Essential disclosures",
    "- RWF 1,200,000 is an illustrative calculation: 5,000 / 25,000 * 6,000,000. It is not a real account balance, testimonial or income guarantee.",
    "- A 1% airtime cashback illustration gives RWF 50 on RWF 5,000; actual credit must be verified.",
    "- Paid and delivered utilities linked to the member account grant QTONE access for 30 days.",
    "- Eligible visits count once per member and item every 30 days; no 30-second watch threshold. Self/admin/bot activity is excluded.",
    "- Only measurable in-app activity qualifies; hidden native iframe clicks are not measured.",
    "- A cash-out request is not a completed payout. Provider-confirmed wallet credit is required.",
    "- Any later transfer from Mobile Money to a bank is outside QTONE’s current creator cash-out flow and follows that provider’s rules and fees.",
    "- Do not use fake PINs/OTPs that might be mistaken for real codes. Hide personal identifiers.",
    "",
    "## Shoot checklist",
    "- Capture real phone and desktop workflows separately; show demo figures with DEMONSTRATION labels.",
    "- Get model releases and rights for every creator’s content. No implied bank or celebrity endorsement.",
    "- Use licensed music and readable burned-in captions; keep text inside the mobile safe area.",
    "- Test alternate hooks A: Everyday airtime; B: Discover creators; C: One creator workspace.",
    "",
    "## Suggested caption",
    "Everyday utilities. Creators worth discovering. Get to know QTONE and learn how eligible visits support creator rewards. Availability and terms apply. Illustrative earnings are not guaranteed.",
    "",
    "## Research references",
    "- https://ads.tiktok.com/resources/help/article/creative-best-practices?lang=en",
    "- https://ads.tiktok.com/resources/help/article/about-tiktoks-content-quality-standard-for-creator-commercial-content?lang=en",
]
(OUT / "QTONE_Advertising_Film_Script.md").write_text("\n".join(brief), encoding="utf-8")
(OUT / "layout-check.json").write_text(json.dumps({"pages": page_no, "text_blocks": len(text_bounds)}, indent=2))
print(f"Created {PDF} ({page_no} pages)")
print("Voiceover words:", sum(len(s["vo"].split()) for s in SCENES))
