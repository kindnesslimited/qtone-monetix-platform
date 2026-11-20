const base = import.meta.env.BASE_URL;
export default function Optimize() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title">ANALYZE. OPTIMIZE. MAXIMIZE REVENUE.</h1>
      <div className="deck-columns mt-[6vh]">
        <p className="deck-copy">Use audience evidence to improve content, strengthen sponsor offers and evaluate returns.</p>
        <p className="deck-copy">Unlock new revenue opportunities, build direct relationships with your audience, and make smarter business decisions with MONETIX.</p>
      </div>
      <div className="deck-rule" />
      <p className="deck-label">Business opportunities depend on tracked engagement and verified commercial results—not guaranteed revenue.</p>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>01 · AUDIENCE EVIDENCE</span></div>
    </div>
  );
}
