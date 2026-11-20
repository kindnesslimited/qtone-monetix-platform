const base = import.meta.env.BASE_URL;
export default function Measurement() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title">Data-driven decisions &amp; ROI</h1>
      <p className="deck-copy">MONETIX equips Radio and TV broadcasters with valuable digital audience insights to improve programming, strengthen commercial strategies, and make informed investment decisions.</p>
      <div className="deck-columns mt-[5vh]">
        <p className="deck-copy">Analytics measure tracked online activity, not total broadcast reach. Content plays indicate starts, while unique users or devices are reported separately.</p>
        <p className="deck-copy">ROI is evaluated using verified incremental revenue and associated costs, including content rights, delivery, messaging, and services.</p>
      </div>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>05 · MEASUREMENT DEFINITIONS</span></div>
    </div>
  );
}
