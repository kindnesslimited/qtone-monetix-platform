const base = import.meta.env.BASE_URL;
export default function Readiness() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">Igenzura ryo gutangiza</h1>
    <img src={`${base}qtone-product-hero.png`} crossOrigin="anonymous" alt="Amafoto nyakuri ya QTONE: serivisi no kubona ibihangano" className="w-full h-[44vh] object-contain"/>
    <p className="qt-copy mt-[2vh]">Serivisi zagenzuwe. Ibihangano byemewe. Ibihembo bifite inkunga. Ubwishyu bwemejwe.</p>
    <p className="qt-caption">Wagure ugana ku ntego z’ukwezi ari uko gutanga serivisi, ubufasha n’ibaruramari byizewe. Amafoto si icyemezo cy’imiyoboro ikora, ubwishyu cyangwa amafaranga yabonetse.</p>
    <footer className="qt-footer"><span>QTONE</span><span>Ibimenyetso mbere yo kwagura</span></footer>
  </div>;
}
