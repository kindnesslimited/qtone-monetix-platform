import { eq } from "drizzle-orm";
import { db, siteContentTable } from "@workspace/db";

export const DEFAULT_SITE_CONTENT = [
  { key: "home.heroEyebrow", page: "Home", label: "Home · intro line", value: "A home for broadcaster-led growth" },
  { key: "home.heroHeadline", page: "Home", label: "Home · main headline", value: "Your broadcast.\nYour people.\nMore possibility." },
  { key: "home.heroSummary", page: "Home", label: "Home · introduction", value: "Monetix helps radio and TV stations connect live broadcasts with listeners, shape market-fit access, and build stronger audience relationships." },
  { key: "home.listenerCta", page: "Home", label: "Home · listener button", value: "Find a radio station" },
  { key: "home.ownerCta", page: "Home", label: "Home · broadcaster button", value: "I run a station" },
  { key: "home.listenerChoiceTitle", page: "Home", label: "Home · listener callout title", value: "Find your station" },
  { key: "home.listenerChoiceCopy", page: "Home", label: "Home · listener callout", value: "Browse available radio stations and open a station’s listener page." },
  { key: "home.ownerChoiceTitle", page: "Home", label: "Home · owner callout title", value: "Make your next move" },
  { key: "home.ownerChoiceCopy", page: "Home", label: "Home · owner callout", value: "Tell us about your station and request to join Monetix." },
  { key: "home.storyTitle", page: "Home", label: "Home · services heading", value: "Start with the signal.\nGrow from there." },
  { key: "home.storySummary", page: "Home", label: "Home · services introduction", value: "One clear listener experience, with room to build the business around it—on your terms." },
  { key: "home.pillar1Title", page: "Home", label: "Home · service 1 heading", value: "Keep your station yours" },
  { key: "home.pillar1Copy", page: "Home", label: "Home · service 1 copy", value: "Your name, identity and voice stay at the centre. Monetix gives people a clear way to find and listen to your broadcast." },
  { key: "home.pillar2Title", page: "Home", label: "Home · service 2 heading", value: "Connect the live signal" },
  { key: "home.pillar2Copy", page: "Home", label: "Home · service 2 copy", value: "Bring an existing radio stream to a listener page. Stream hosting and availability remain with the station’s streaming provider." },
  { key: "home.pillar3Title", page: "Home", label: "Home · service 3 heading", value: "Set access for your market" },
  { key: "home.pillar3Copy", page: "Home", label: "Home · service 3 copy", value: "For configured radio services, listeners can pay in supported local currencies and payment methods. Availability and terms are set up per station." },
  { key: "home.pillar4Title", page: "Home", label: "Home · service 4 heading", value: "Build a closer audience" },
  { key: "home.pillar4Copy", page: "Home", label: "Home · service 4 copy", value: "Membership, paid recordings, audience reporting and sponsor offers can be explored as configured services—not assumed features." },
  { key: "home.marketTitle", page: "Home", label: "Home · market heading", value: "Different markets.\nA more useful setup." },
  { key: "home.marketSummary", page: "Home", label: "Home · market introduction", value: "Payment options and prices are configured for each station and supported market. Listener access details are shown on the station page before they proceed." },
  { key: "home.ownerSectionTitle", page: "Home", label: "Home · join heading", value: "Good launches\nstart with a conversation." },
  { key: "home.ownerSectionSummary", page: "Home", label: "Home · join introduction", value: "Tell us what you broadcast, where you operate, and how people listen today." },
  { key: "home.step1Title", page: "Home", label: "Home · first step heading", value: "Tell us what you broadcast" },
  { key: "home.step1Copy", page: "Home", label: "Home · first step copy", value: "Radio or TV, where you operate, and how people listen today." },
  { key: "home.step2Title", page: "Home", label: "Home · second step heading", value: "Agree what is in scope" },
  { key: "home.step2Copy", page: "Home", label: "Home · second step copy", value: "Review streaming, local access and any additional configured services." },
  { key: "home.step3Title", page: "Home", label: "Home · third step heading", value: "Prepare and publish" },
  { key: "home.step3Copy", page: "Home", label: "Home · third step copy", value: "Confirm station details, test the listener path and share your page." },
  { key: "home.closeTitle", page: "Home", label: "Home · closing heading", value: "Let’s make your\nbroadcast easier to find." },
  { key: "radio.title", page: "Radio", label: "Radio directory · title", value: "Find the voices\nyou came for." },
  { key: "radio.summary", page: "Radio", label: "Radio directory · introduction", value: "Explore stations published on Monetix. Choose a station to open its listener page and see its current access details." },
  { key: "radio.searchPlaceholder", page: "Radio", label: "Radio directory · search placeholder", value: "Search by station, location, frequency or station link" },
  { key: "radio.searchHint", page: "Radio", label: "Radio directory · search help", value: "Search across station names, listed frequencies, descriptions and station links." },
  { key: "radio.emptyTitle", page: "Radio", label: "Radio directory · empty title", value: "No radio stations are published yet" },
  { key: "radio.emptyCopy", page: "Radio", label: "Radio directory · empty message", value: "There are no stations to browse at the moment. Check back later." },
  { key: "radio.accessNote", page: "Radio", label: "Radio directory · access note", value: "Access requirements and payment options can vary by station. The station’s listener page has the current details. Live availability depends on the broadcaster’s stream." },
  { key: "tv.title", page: "TV", label: "TV page · title", value: "Watch the story\nas it happens." },
  { key: "tv.summary", page: "TV", label: "TV page · introduction", value: "Go straight to a live TV broadcast from one of the stations below. Each link opens the broadcaster’s own live page." },
  { key: "tv.note", page: "TV", label: "TV page · note", value: "TV playback is provided on each station’s own website. Monetix links you directly to the supplied live destination." },
  { key: "tv.bbUrl", page: "TV", label: "B&B KIGALI TV · HTTPS live page URL", value: "https://bbkigali.com/live" },
  { key: "tv.efmUrl", page: "TV", label: "EFM TV · HTTPS live page URL", value: "https://efmtz.info/live" },
  { key: "owners.title", page: "For broadcasters", label: "Owner application · title", value: "Bring your station\nto Monetix." },
  { key: "owners.summary", page: "For broadcasters", label: "Owner application · introduction", value: "Share a few details. The Monetix team will review your station, market, stream and payment setup before confirming the next steps." },
  { key: "owners.success", page: "For broadcasters", label: "Owner application · confirmation", value: "Your request is saved. We’ll review your station details and contact you using the email you provided." },
  { key: "global.footerTagline", page: "Shared site", label: "Shared site · footer tagline", value: "Broadcasts, closer to the people who listen." },
  { key: "global.announcement", page: "Shared site", label: "Shared site · optional announcement", value: "" },
] as const;

export type SiteContentKey = (typeof DEFAULT_SITE_CONTENT)[number]["key"];

export function isSiteContentKey(value: string): value is SiteContentKey {
  return DEFAULT_SITE_CONTENT.some((item) => item.key === value);
}

export async function listSiteContent() {
  const rows = await db.select().from(siteContentTable);
  const byKey = new Map(rows.map((row) => [row.key, row]));
  return DEFAULT_SITE_CONTENT.map((item) => {
    const saved = byKey.get(item.key);
    return {
      key: item.key,
      page: item.page,
      label: item.label,
      value: saved?.value ?? item.value,
      updatedAt: saved?.updatedAt ?? null,
      isCustomized: Boolean(saved),
    };
  });
}

export async function saveSiteContent(key: SiteContentKey, value: string, updatedBy: string) {
  const item = DEFAULT_SITE_CONTENT.find((candidate) => candidate.key === key);
  if (!item) return null;
  const [saved] = await db.insert(siteContentTable).values({
    key,
    page: item.page,
    label: item.label,
    value,
    updatedBy,
  }).onConflictDoUpdate({
    target: siteContentTable.key,
    set: { value, updatedBy, page: item.page, label: item.label, updatedAt: new Date() },
  }).returning();
  return {
    key: saved.key,
    page: saved.page,
    label: saved.label,
    value: saved.value,
    updatedAt: saved.updatedAt,
    isCustomized: true,
  };
}

export async function getSavedSiteContent(key: SiteContentKey): Promise<string> {
  const [row] = await db.select({ value: siteContentTable.value })
    .from(siteContentTable)
    .where(eq(siteContentTable.key, key))
    .limit(1);
  return row?.value ?? DEFAULT_SITE_CONTENT.find((item) => item.key === key)!.value;
}
