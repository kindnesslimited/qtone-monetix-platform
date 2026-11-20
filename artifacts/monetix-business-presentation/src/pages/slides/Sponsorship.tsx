const base = import.meta.env.BASE_URL;
export default function Sponsorship() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title">Strengthen Sponsorship Sales</h1>
      <div className="deck-columns mt-[8vh]">
        <div>
          <p className="deck-copy">Present measurable audience insights to advertisers and institutional partners.</p>
        </div>
        <div>
          <h2 className="deck-subhead">Unlock Revenue Opportunities</h2>
          <p className="deck-copy">Use real engagement data to develop more compelling sponsorship packages.</p>
        </div>
      </div>
      <div className="deck-rule" />
      <p className="deck-label">Online engagement evidence is not a claim about total FM or television audience reach.</p>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>04 · COMMERCIAL OPPORTUNITIES</span></div>
    </div>
  );
}
