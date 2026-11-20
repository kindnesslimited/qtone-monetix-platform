const base = import.meta.env.BASE_URL;
export default function Close() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <div className="flex items-center gap-[1.6vw]">
      <img src={`${base}qtone-mark.png`} crossOrigin="anonymous" alt="QTONE logo" className="w-[4.8vw] h-[4.8vw] object-contain"/>
      <p className="text-primary text-[3vw] font-bold m-0">QTONE</p>
    </div>
    <h1 className="qt-title mt-[8vh]">The next step in Rwanda</h1>
    <p className="qt-sub">SIGA ART RWANDA LTD</p>
    <p className="qt-copy">Request a QTONE demonstration, creator onboarding or a measurable public-partner pilot.</p>
    <div className="qt-panel mt-[5vh]"><p className="qt-copy m-0">Eligible utilities fund the collective pool. Genuine qualified QTONE views determine each creator's approved share.</p></div>
    <footer className="qt-footer"><span>Company selling the QTONE project in Rwanda</span><span>Rwanda only</span></footer>
  </div>;
}
