export default function FundingFlow() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">The reward funding flow</h1>
    <div className="qt-flow mt-[11vh]">
      <div className="qt-flow-item"><h2 className="qt-sub">Eligible sale</h2><p className="qt-copy">Paid, delivered and reconciled.</p></div>
      <div className="qt-flow-item"><h2 className="qt-sub">2% provision</h2><p className="qt-copy">Recorded once per eligible sale.</p></div>
      <div className="qt-flow-item"><h2 className="qt-sub">Funded account</h2><p className="qt-copy">QTONE creator reward account.</p></div>
      <div className="qt-flow-item"><h2 className="qt-sub">Creator payout</h2><p className="qt-copy">Approved allocation and confirmed settlement.</p></div>
    </div>
    <p className="qt-caption mt-[7vh]">A ledger entry is not a money transfer. Reconcile actual funding before presenting a withdrawable balance.</p>
    <footer className="qt-footer"><span>QTONE</span><span>Proposed account designation; traceable funding</span></footer>
  </div>;
}
