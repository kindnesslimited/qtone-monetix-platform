const base = import.meta.env.BASE_URL;
export default function Availability() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title">Product images &amp; availability</h1>
      <div className="deck-columns">
        <div>
          <h2 className="deck-subhead">Genuine application images</h2>
          <p className="deck-copy">Discovery, EFM creator profiles, mobile navigation and trial access were captured from the current Monetix preview on 2 November 2026.</p>
          <p className="deck-label">Device frames are designed compositions. Displayed figures are not audited audience or revenue results.</p>
        </div>
        <div>
          <h2 className="deck-subhead">Services require setup</h2>
          <p className="deck-copy">Feeds, content rights, social connections, payments, analytics and messaging depend on market configuration and provider approval.</p>
          <p className="deck-label">WhatsApp admin sending still needs authorization and an approved template. SMS is not currently active.</p>
        </div>
      </div>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>SOURCE · SUPPLIED OCTOBER 2026 OVERVIEW</span></div>
    </div>
  );
}
