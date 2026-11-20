const base = import.meta.env.BASE_URL;
export default function AudienceData() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title compact">MONETIX — TURN AUDIENCE DATA INTO BUSINESS OPPORTUNITIES</h1>
      <p className="deck-subhead">Measure Engagement. Build Relationships. Attract Sponsors.</p>
      <p className="deck-copy">MONETIX provides Radio and TV broadcasters with a centralized platform to:</p>
      <div className="deck-columns mt-[3vh]">
        <p className="deck-copy"><strong>Track Digital Audiences:</strong> Measure website visits and engagement across Radio, TV, VOD, and free content.</p>
        <p className="deck-copy"><strong>Build Your Own Member Database:</strong> Manage permission-based audience contacts and monitor repeat engagement.</p>
      </div>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>04 · PERMISSION-BASED AUDIENCES</span></div>
    </div>
  );
}
