const base = import.meta.env.BASE_URL;
export default function RevenueOpportunities() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title compact">MONETIX — ONE PLATFORM. MULTIPLE REVENUE OPPORTUNITIES.</h1>
      <p className="deck-subhead">Turn Your Radio &amp; TV Audience into Measurable Business Value.</p>
      <div className="deck-columns mt-[5vh]">
        <p className="deck-copy">MONETIX brings content monetization, audience membership, engagement analytics, and sponsor opportunities together in one platform.</p>
        <p className="deck-copy">Offer free or premium content, build direct relationships with your audience, and use measurable online engagement to attract advertisers and institutional partners.</p>
      </div>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>04 · BUSINESS VALUE</span></div>
    </div>
  );
}
