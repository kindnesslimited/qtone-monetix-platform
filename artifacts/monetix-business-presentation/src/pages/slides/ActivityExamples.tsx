const base = import.meta.env.BASE_URL;
export default function ActivityExamples() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title compact">MANAGEMENT BENEFITS — DATA-DRIVEN DECISIONS &amp; ROI</h1>
      <p className="deck-copy">An illustrative overview of audience engagement, content performance, and revenue opportunities to support smarter management decisions.</p>
      <table className="deck-table">
        <thead><tr><th>Tracked activity</th><th>Sample total</th></tr></thead>
        <tbody>
          <tr><td>Website visits (sessions)</td><td>20,000</td></tr>
          <tr><td>Online radio play starts</td><td>6,000</td></tr>
          <tr><td>Online TV play starts</td><td>3,000</td></tr>
          <tr><td>VOD play starts</td><td>2,000</td></tr>
          <tr><td>Other free-content views</td><td>5,000</td></tr>
        </tbody>
      </table>
      <p className="deck-label mt-[3vh]">Illustrative activity—not actual platform results. These different event types must not be added as unique audience members.</p>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>05 · SAMPLE ACTIVITY</span></div>
    </div>
  );
}
