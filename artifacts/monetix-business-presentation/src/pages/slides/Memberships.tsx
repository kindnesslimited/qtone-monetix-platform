const base = import.meta.env.BASE_URL;
export default function Memberships() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title compact">SMALL MONTHLY PAYMENTS. BIG REVENUE POTENTIAL.</h1>
      <div className="deck-split">
        <div>
          <p className="deck-copy">Turn your Radio and TV audience into paying members. Offer exclusive content through affordable monthly subscriptions and build a sustainable, recurring revenue stream.</p>
          <p className="deck-subhead mt-[4vh]">More Members. Stronger Engagement. More Revenue.</p>
        </div>
        <img src={`${base}access-desktop.jpg`} crossOrigin="anonymous" alt="Actual Monetix seven-day trial-access screen; no payment transaction is shown" className="deck-figure" />
      </div>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>02 · REVENUE POTENTIAL</span></div>
    </div>
  );
}
