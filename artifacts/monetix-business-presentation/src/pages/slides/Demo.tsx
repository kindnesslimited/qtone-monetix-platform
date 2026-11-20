const base = import.meta.env.BASE_URL;
export default function Demo() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title compact">BOOK YOUR PERSONALIZED MONETIX DEMO NOW!</h1>
      <div className="deck-split">
        <div>
          <p className="deck-copy">Contact DM Broadcast today to explore your revenue potential, experience the platform in action, and receive a tailored commercial proposal for your market.</p>
          <p className="deck-subhead mt-[5vh]">MONETIX — YOUR CONTENT. YOUR AUDIENCE. YOUR REVENUE.</p>
        </div>
        <img src={`${base}monetix-product-hero.png`} crossOrigin="anonymous" alt="Monetix discovery and EFM creator experience" className="deck-figure" />
      </div>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>06 · YOUR NEXT STEP</span></div>
    </div>
  );
}
