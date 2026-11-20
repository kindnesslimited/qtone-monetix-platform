const base = import.meta.env.BASE_URL;
export default function ContentValue() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title">CREATE VALUE. GENERATE REVENUE.</h1>
      <div className="deck-split">
        <img src={`${base}monetix-creator-showcase.png`} crossOrigin="anonymous" alt="Actual EFM creator profile across desktop and mobile" className="deck-figure" />
        <p className="deck-copy">Turn your Radio and TV programmes into a new revenue stream with MONETIX. Give your content a second life through premium on-demand access and affordable subscriptions.</p>
      </div>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>01 · CONTENT VALUE</span></div>
    </div>
  );
}
