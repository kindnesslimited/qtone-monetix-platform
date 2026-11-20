export default function AllocationFormula() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">The creator allocation formula</h1>
    <div className="qt-panel mt-[7vh]">
      <p className="text-[3.3vw] leading-[1.3] font-bold m-0">Creator qualified views ÷ total eligible qualified views × funded reward pool</p>
    </div>
    <p className="qt-copy mt-[6vh]">Use the same Rwanda market, eligible content scope and reporting period.</p>
    <p className="qt-caption">This is a share-based formula—not a fixed price per view. Hold the pool for review if total qualified views are zero.</p>
    <footer className="qt-footer"><span>QTONE</span><span>Transparent proportional allocation</span></footer>
  </div>;
}
