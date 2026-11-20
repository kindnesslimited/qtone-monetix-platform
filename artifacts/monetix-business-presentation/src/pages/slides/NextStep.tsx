const base = import.meta.env.BASE_URL;
export default function NextStep() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title">TAKE THE NEXT STEP TODAY!</h1>
      <div className="deck-split">
        <div>
          <p className="deck-subhead">Don&apos;t Just Broadcast. Engage, Monetize and Grow with MONETIX.</p>
          <p className="deck-copy">Contact DM Broadcast to schedule your MONETIX demo and discover how to turn your Radio or TV audience into paying members and recurring revenue.</p>
        </div>
        <img src={`${base}monetix-product-hero.png`} crossOrigin="anonymous" alt="Genuine Monetix desktop and mobile views" className="deck-figure" />
      </div>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>02 · PERSONALIZED DEMONSTRATION</span></div>
    </div>
  );
}
