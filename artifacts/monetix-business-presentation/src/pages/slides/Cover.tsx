const base = import.meta.env.BASE_URL;
export default function Cover() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix — Create. Connect. Earn." className="w-[22vw] h-[8vh] object-contain object-left" />
      <div className="grid grid-cols-[.9fr_1.2fr] gap-[2vw] items-center mt-[4vh]">
        <div>
          <h1 className="text-[5.6vw] font-bold leading-[1.05] m-0 text-balance">Turn Your Audience into Revenue</h1>
          <p className="deck-copy mt-[4vh]">Engage Your Audience. Monetize Your Content. Grow Your Business.</p>
        </div>
        <img src={`${base}monetix-product-hero.png`} crossOrigin="anonymous" alt="Actual Monetix discovery screen and EFM mobile creator profile in device frames" className="w-full h-[65vh] object-contain" />
      </div>
      <div className="deck-footer"><span>MONETIX · BUSINESS OVERVIEW</span><span>RADIO · TV · CONTENT CREATORS</span></div>
    </div>
  );
}
