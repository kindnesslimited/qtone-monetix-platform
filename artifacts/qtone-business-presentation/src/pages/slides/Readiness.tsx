const base = import.meta.env.BASE_URL;
export default function Readiness() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">The Rwanda rollout controls</h1>
    <img src={`${base}qtone-product-hero.png`} crossOrigin="anonymous" alt="Real QTONE utilities and mobile discovery product images" className="w-full h-[44vh] object-contain"/>
    <p className="qt-copy mt-[2vh]">Verified services. Authorized content. Funded rewards. Confirmed payouts.</p>
    <p className="qt-caption">Expand toward the monthly sales targets only after delivery, support and financial reconciliation are reliable. Screenshots do not certify integrations, live payments or earnings.</p>
    <footer className="qt-footer"><span>QTONE</span><span>Evidence before scale</span></footer>
  </div>;
}
