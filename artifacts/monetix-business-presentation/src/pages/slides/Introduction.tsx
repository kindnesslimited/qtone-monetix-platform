const base = import.meta.env.BASE_URL;
export default function Introduction() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title">WHAT IS MONETIX?</h1>
      <div className="deck-split">
        <div>
          <p className="deck-copy">MONETIX is an innovative monetization platform designed for Radio and TV broadcasters, enabling you to transform your listeners, viewers, and digital audiences into new revenue opportunities.</p>
          <div className="deck-rule" />
          <p className="deck-copy">With MONETIX, your audience is more than just viewers and listeners — it&apos;s your business opportunity.</p>
        </div>
        <img src={`${base}discover-desktop.jpg`} crossOrigin="anonymous" alt="Actual Monetix discovery page" className="deck-figure" />
      </div>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>01 · PLATFORM OVERVIEW</span></div>
    </div>
  );
}
