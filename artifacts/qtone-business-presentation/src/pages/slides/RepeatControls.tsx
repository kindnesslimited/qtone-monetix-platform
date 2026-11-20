export default function RepeatControls() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">The playback safeguards</h1>
    <div className="qt-thirds mt-[10vh]">
      <div><p className="qt-sub">30 seconds</p><p className="qt-copy">Documented minimum playback default.</p></div>
      <div><p className="qt-sub">One per day</p><p className="qt-copy">Same member, same content; rolling one-day window.</p></div>
      <div><p className="qt-sub">Genuine viewers</p><p className="qt-copy">Self-views and known automated traffic excluded.</p></div>
    </div>
    <p className="qt-caption mt-[9vh]">These defaults are configurable. They are not a claim that live administrator settings were audited for this brochure.</p>
    <footer className="qt-footer"><span>QTONE</span><span>Documented policy defaults</span></footer>
  </div>;
}
