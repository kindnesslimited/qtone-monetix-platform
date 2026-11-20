export default function CustomerJourney() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">The customer journey</h1>
    <div className="mt-[3vh]">
      <div className="qt-step"><span className="qt-step-label">1</span><p className="qt-copy">Choose an eligible utility.</p></div>
      <div className="qt-step"><span className="qt-step-label">2</span><p className="qt-copy">Validate the receiving details and available options.</p></div>
      <div className="qt-step"><span className="qt-step-label">3</span><p className="qt-copy">Approve payment; await confirmed service delivery.</p></div>
      <div className="qt-step"><span className="qt-step-label">4</span><p className="qt-copy">Receive the receipt and applicable 30-day content access.</p></div>
    </div>
    <p className="qt-caption">Pending or failed delivery is not a successful purchase. Valid access should not prompt another purchase before expiry.</p>
    <footer className="qt-footer"><span>QTONE</span><span>Service first; access after delivery</span></footer>
  </div>;
}
