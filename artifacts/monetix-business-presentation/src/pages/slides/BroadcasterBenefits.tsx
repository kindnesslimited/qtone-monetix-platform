const base = import.meta.env.BASE_URL;
export default function BroadcasterBenefits() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title compact">ONE PLATFORM. MORE VALUE FOR BROADCASTERS AND AUDIENCES.</h1>
      <h2 className="deck-subhead">BENEFITS FOR BROADCASTERS</h2>
      <div className="deck-columns">
        <div>
          <p className="deck-copy"><strong>Generate New Revenue:</strong> Turn listeners and viewers into paying members through affordable subscriptions.</p>
          <p className="deck-copy"><strong>Build Audience Loyalty:</strong> Create direct, lasting relationships with your members.</p>
        </div>
        <div>
          <p className="deck-copy"><strong>Maximize Content Value:</strong> Monetize Radio and TV programmes beyond their original broadcast.</p>
          <p className="deck-copy"><strong>Make Smarter Decisions:</strong> Use audience insights to improve content and strengthen sponsorship opportunities.</p>
        </div>
      </div>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>03 · WHY CHOOSE MONETIX?</span></div>
    </div>
  );
}
