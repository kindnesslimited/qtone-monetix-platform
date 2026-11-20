export default function Cashout() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">The Rwanda cash-out process</h1>
    <div className="qt-flow mt-[9vh]">
      <div className="qt-flow-item"><h2 className="qt-sub">Request</h2><p className="qt-copy">Verified creator mobile-money number.</p></div>
      <div className="qt-flow-item"><h2 className="qt-sub">Authorize</h2><p className="qt-copy">Admin review and payer approval.</p></div>
      <div className="qt-flow-item"><h2 className="qt-sub">Transfer</h2><p className="qt-copy">Matching BeSoft debit and creator credit.</p></div>
      <div className="qt-flow-item"><h2 className="qt-sub">Confirm</h2><p className="qt-copy">Settled receipt; allocation marked paid.</p></div>
    </div>
    <p className="qt-caption mt-[5vh]">Partial requests from 1 RWF available balance, subject to provider limits. Zero-fee transfers only. Reconcile uncertain outcomes; do not retry blindly.</p>
    <footer className="qt-footer"><span>QTONE</span><span>No payout is executed by this presentation</span></footer>
  </div>;
}
