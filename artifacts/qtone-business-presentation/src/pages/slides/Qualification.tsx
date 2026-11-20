export default function Qualification() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">The qualified playback checks</h1>
    <div className="mt-[4vh]">
      <div className="qt-step"><span className="qt-step-label">✓</span><p className="qt-copy">Signed-in member with a known country.</p></div>
      <div className="qt-step"><span className="qt-step-label">✓</span><p className="qt-copy">Published, active, eligible QTONE audio/video media asset.</p></div>
      <div className="qt-step"><span className="qt-step-label">✓</span><p className="qt-copy">Server-measured playing time—not a page refresh.</p></div>
      <div className="qt-step"><span className="qt-step-label">✓</span><p className="qt-copy">Correct creator attribution and reporting period.</p></div>
    </div>
    <footer className="qt-footer"><span>QTONE</span><span>Eligibility precedes allocation</span></footer>
  </div>;
}
