export default function RewardPool() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">The utility-funded reward pool</h1>
    <div className="qt-columns items-center mt-[5vh]">
      <div><p className="qt-number">2%</p><p className="qt-copy">of eligible utility sales</p></div>
      <div className="qt-panel">
        <p className="qt-copy">1,000 RWF eligible sale</p>
        <p className="text-[5vw] leading-[1.1] font-bold my-[3vh]">20 RWF</p>
        <p className="qt-copy">allocated to the collective creator pool</p>
      </div>
    </div>
    <p className="qt-caption mt-[5vh]">A funded sales allocation—not an extra customer surcharge, fixed creator payment or assumed company profit.</p>
    <footer className="qt-footer"><span>QTONE</span><span>Illustrative purchase</span></footer>
  </div>;
}
