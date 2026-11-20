export default function CreatorStatement() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">The creator earnings statement</h1>
    <div className="qt-step"><span className="qt-step-label">A</span><p className="qt-copy">Rwanda reporting period and qualified-view share.</p></div>
    <div className="qt-step"><span className="qt-step-label">B</span><p className="qt-copy">Eligible sales, funded 2% pool and creator allocation.</p></div>
    <div className="qt-step"><span className="qt-step-label">C</span><p className="qt-copy">Pending review and funded available balance.</p></div>
    <div className="qt-step"><span className="qt-step-label">D</span><p className="qt-copy">Cash-out requests, confirmed payments and receipts.</p></div>
    <p className="qt-caption">A calculated reward and a completed mobile-money payment must be reported separately.</p>
    <footer className="qt-footer"><span>QTONE</span><span>Required reporting model—not a live account statement</span></footer>
  </div>;
}
