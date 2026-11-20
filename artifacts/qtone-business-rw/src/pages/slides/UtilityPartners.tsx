const base = import.meta.env.BASE_URL;
export default function UtilityPartners() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">Abafatanyabikorwa ba serivisi</h1>
    <div className="qt-split">
      <div>
        <p className="qt-copy">Mwumvikane kuri serivisi zemewe, gutanga serivisi byizewe n’inkunga irambye ya 2%.</p>
        <p className="qt-copy">Huza ubucuruzi, ibyasubijwe inyuma, kwishyurana n’ubufasha bw’abakiriya.</p>
        <p className="qt-caption">98% zisigaye si inyungu ya QTONE gusa. Ibigurishwa bihari n’amasezerano yemewe ni ingenzi.</p>
      </div>
      <img src={`${base}utilities-desktop.jpg`} crossOrigin="anonymous" alt="Urupapuro nyakuri rwa QTONE rwerekana serivisi" className="qt-figure"/>
    </div>
    <footer className="qt-footer"><span>QTONE</span><span>Isura nyakuri; si icyemezo ko serivisi yatanzwe</span></footer>
  </div>;
}
