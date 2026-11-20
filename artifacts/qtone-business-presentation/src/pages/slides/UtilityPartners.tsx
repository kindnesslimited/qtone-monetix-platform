const base = import.meta.env.BASE_URL;
export default function UtilityPartners() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">The utility partner proposition</h1>
    <div className="qt-split">
      <div>
        <p className="qt-copy">Agree service eligibility, reliable delivery and sustainable 2% funding.</p>
        <p className="qt-copy">Reconcile sales, reversals, settlement obligations and customer support.</p>
        <p className="qt-caption">The remaining 98% is not automatically platform profit. Catalog availability and approved commercial terms matter.</p>
      </div>
      <img src={`${base}utilities-desktop.jpg`} crossOrigin="anonymous" alt="Real QTONE utilities screen with service catalog" className="qt-figure"/>
    </div>
    <footer className="qt-footer"><span>QTONE</span><span>Actual interface; not proof of production delivery</span></footer>
  </div>;
}
