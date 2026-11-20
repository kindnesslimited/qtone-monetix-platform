const base = import.meta.env.BASE_URL;
export default function AudienceBenefits() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title">BENEFITS FOR YOUR AUDIENCE</h1>
      <div className="deck-split">
        <div>
          <p className="deck-copy"><strong>Exclusive Content:</strong> Access premium Radio and TV programmes.</p>
          <p className="deck-copy"><strong>Watch &amp; Listen Anytime:</strong> Enjoy favourite programmes on demand.</p>
          <p className="deck-copy"><strong>Affordable Membership:</strong> Unlock valuable content with low monthly payments.</p>
          <p className="deck-copy"><strong>Stay Connected:</strong> Receive updates and interact with your favourite broadcaster.</p>
        </div>
        <img src={`${base}monetix-creator-mobile.png`} crossOrigin="anonymous" alt="Real EFM creator page on a phone" className="deck-figure" />
      </div>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>03 · AUDIENCE BENEFITS</span></div>
    </div>
  );
}
