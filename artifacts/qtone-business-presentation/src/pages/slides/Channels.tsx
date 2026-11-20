const base = import.meta.env.BASE_URL;
export default function Channels() {
  return <div className="qt-deck relative w-screen h-screen overflow-hidden">
    <h1 className="qt-title">The creator channel hub</h1>
    <div className="qt-split">
      <div>
        <p className="qt-copy">Bring authorized social channels, websites, radio and TV into one QTONE profile.</p>
        <p className="qt-copy">Prioritize native uploads, lawful imports and permitted official embeds.</p>
        <p className="qt-caption">Adding a link is not an authorized connection. External playback restrictions still apply. Not every channel must be connected to earn.</p>
      </div>
      <img src={`${base}qtone-mobile-showcase.png`} crossOrigin="anonymous" alt="Genuine QTONE mobile discovery interface" className="qt-figure"/>
    </div>
    <footer className="qt-footer"><span>QTONE</span><span>Real application-preview capture</span></footer>
  </div>;
}
