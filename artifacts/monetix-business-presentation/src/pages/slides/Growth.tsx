const base = import.meta.env.BASE_URL;
export default function Growth() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title compact">YOUR AUDIENCE HAS VALUE. START MONETIZING IT TODAY!</h1>
      <p className="deck-subhead mt-[7vh]">DON&apos;T JUST BROADCAST. TURN YOUR CONTENT INTO REVENUE WITH MONETIX.</p>
      <p className="deck-copy max-w-[78vw] mt-[5vh]">Discover how MONETIX can help your Radio or TV station attract paying members, unlock sponsorship opportunities, and build recurring revenue streams.</p>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>06 · TAILORED TO YOUR MARKET</span></div>
    </div>
  );
}
