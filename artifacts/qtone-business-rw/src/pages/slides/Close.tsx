const base = import.meta.env.BASE_URL;
export default function Close() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <div className="flex items-center gap-[1.6vw]">
      <img src={`${base}qtone-mark.png`} crossOrigin="anonymous" alt="Ikirango cya QTONE" className="w-[4.8vw] h-[4.8vw] object-contain"/>
      <p className="text-primary text-[3vw] font-bold m-0">QTONE</p>
    </div>
    <h1 className="qt-title mt-[8vh]">Intambwe ikurikira mu Rwanda</h1>
    <p className="qt-sub">SIGA ART RWANDA LTD</p>
    <p className="qt-copy">Saba kumurikirwa QTONE, gufungura konti y’umuhanzi cyangwa igerageza ripimwa n’abafatanyabikorwa.</p>
    <div className="qt-panel mt-[5vh]"><p className="qt-copy m-0">Serivisi zemewe zitera inkunga ikigega rusange. Kurebwa nyakuri kwa QTONE kujuje ibisabwa kugena umugabane wa buri muhanzi.</p></div>
    <footer className="qt-footer"><span>Ikigo gicuruza umushinga wa QTONE mu Rwanda</span><span>U Rwanda gusa</span></footer>
  </div>;
}
