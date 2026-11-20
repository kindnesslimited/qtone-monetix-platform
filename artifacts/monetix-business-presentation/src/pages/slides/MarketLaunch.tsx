const base = import.meta.env.BASE_URL;
export default function MarketLaunch() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title compact">YOUR BROADCAST BUSINESS. YOUR MARKET. YOUR GROWTH.</h1>
      <div className="deck-split">
        <img src={`${base}monetix-creator-showcase.png`} crossOrigin="anonymous" alt="Actual creator experience in desktop and phone frames" className="deck-figure" />
        <div>
          <p className="deck-copy">Whether you operate an independent Radio station or a large media network, MONETIX connects your broadcast content, audience memberships, and revenue opportunities in one platform.</p>
          <p className="deck-copy">We tailor the solution to your business needs and local market, including languages, payment providers, content rights, and performance reporting.</p>
        </div>
      </div>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>06 · FROM STRATEGY TO LAUNCH</span></div>
    </div>
  );
}
