const base = import.meta.env.BASE_URL;
export default function Cover() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <div className="flex items-center gap-[1.6vw]">
      <img src={`${base}qtone-mark.png`} crossOrigin="anonymous" alt="QTONE logo" className="w-[4.8vw] h-[4.8vw] object-contain"/>
      <p className="text-primary text-[3vw] font-bold m-0">QTONE</p>
    </div>
    <div className="qt-split mt-[7vh]">
      <div>
        <h1 className="qt-title">Create in Rwanda.</h1>
        <p className="qt-sub">Earn through everyday utilities.</p>
        <p className="qt-copy">A Rwanda-focused creator economy supported by eligible utility purchases and genuine audience engagement.</p>
      </div>
      <img src={`${base}qtone-product-hero.png`} crossOrigin="anonymous" alt="Real QTONE utility page and mobile discovery page in designed device frames" className="qt-figure"/>
    </div>
    <footer className="qt-footer"><span>SIGA ART RWANDA LTD</span><span>Rwanda creator economy</span></footer>
  </div>;
}
