const base = import.meta.env.BASE_URL;
export default function Channels() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">Imbuga z’umuhanzi hamwe</h1>
    <div className="qt-split">
      <div>
        <p className="qt-copy">Huza imbuga ufitiye uburenganzira, urubuga rwawe, radiyo na televiziyo ku mwirondoro umwe wa QTONE.</p>
        <p className="qt-copy">Shyira imbere ibihangano biri muri QTONE n’ibyo kwinjiza cyangwa kwerekana byemewe.</p>
        <p className="qt-caption">Aderesi y’urubuga gusa si konti yahujwe. Imipaka y’abandi batanga serivisi irubahirizwa. Guhuza imbuga zose si itegeko ryo guhembwa.</p>
      </div>
      <img src={`${base}qtone-mobile-showcase.png`} crossOrigin="anonymous" alt="Isura nyakuri ya QTONE kuri telefoni" className="qt-figure"/>
    </div>
    <footer className="qt-footer"><span>QTONE</span><span>Ifoto nyakuri ya porogaramu mu igerageza</span></footer>
  </div>;
}
