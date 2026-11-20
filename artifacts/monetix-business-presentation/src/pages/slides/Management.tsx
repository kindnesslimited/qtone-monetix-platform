const base = import.meta.env.BASE_URL;
export default function Management() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title">KNOW WHAT WORKS. INVEST WHERE IT COUNTS.</h1>
      <div className="deck-split">
        <div>
          <p className="deck-copy">With MONETIX, Radio and TV management gains valuable insights into digital audience behaviour and content performance.</p>
          <p className="deck-copy">Compare engagement across your website, Radio, TV, and VOD players to identify popular programmes, optimize programming schedules, strengthen advertising offers, and guide investment decisions.</p>
        </div>
        <img src={`${base}creator-desktop.jpg`} crossOrigin="anonymous" alt="Actual EFM creator profile; not an analytics dashboard" className="deck-figure" />
      </div>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>05 · MANAGEMENT BENEFITS</span></div>
    </div>
  );
}
