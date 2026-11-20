export default function CustomerJourney() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">Urugendo rw’umukiriya</h1>
    <div className="mt-[3vh]">
      <div className="qt-step"><span className="qt-step-label">1</span><p className="qt-copy">Hitamo serivisi yemewe.</p></div>
      <div className="qt-step"><span className="qt-step-label">2</span><p className="qt-copy">Genzura amakuru y’uyakira n’amahitamo ahari.</p></div>
      <div className="qt-step"><span className="qt-step-label">3</span><p className="qt-copy">Emeza ubwishyu; utegereze ko serivisi yatanzwe.</p></div>
      <div className="qt-step"><span className="qt-step-label">4</span><p className="qt-copy">Habwa inyemezabwishyu n’iminsi 30 yo kureba.</p></div>
    </div>
    <p className="qt-caption">Igikorwa gitegereje cyangwa cyanze nticyitwa cyarangiye. Uburenganzira bugikora ntibusaba kongera kugura mbere y’uko burangira.</p>
    <footer className="qt-footer"><span>QTONE</span><span>Serivisi ibanza; kureba nyuma yo kuyihabwa</span></footer>
  </div>;
}
