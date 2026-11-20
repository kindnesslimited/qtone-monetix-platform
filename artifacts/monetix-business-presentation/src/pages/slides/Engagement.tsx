const base = import.meta.env.BASE_URL;
export default function Engagement() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title">CONNECT. ENGAGE. GROW.</h1>
      <p className="deck-copy max-w-[78vw]">Build stronger relationships with your audience through MONETIX. Manage member contacts and preferences, and communicate seamlessly via SMS, Email, WhatsApp, and in-platform chat.</p>
      <div className="deck-rule" />
      <p className="text-[4.5vw] leading-[1.18] font-bold max-w-[80vw] mt-[5vh]">One Platform. Multiple Channels. Stronger Audience Engagement</p>
      <p className="deck-label mt-[4vh]">Messaging requires consent, account configuration and provider approval; not all channels are currently active.</p>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>01 · AUDIENCE RELATIONSHIPS</span></div>
    </div>
  );
}
