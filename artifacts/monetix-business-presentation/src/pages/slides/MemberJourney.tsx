const base = import.meta.env.BASE_URL;
export default function MemberJourney() {
  return (
    <div className="monetix-deck relative w-screen h-screen overflow-hidden">
      <h1 className="deck-title">THE MEMBER JOURNEY</h1>
      <p className="text-[4.6vw] font-bold leading-[1.4] mt-[10vh] mb-0">Discover → Register → Subscribe</p>
      <p className="text-[4.6vw] font-bold leading-[1.4] mt-[4vh]">Pay → Enjoy → Renew</p>
      <p className="deck-label mt-[6vh]">Sequence from the business overview. Access offers and available payment methods vary by market.</p>
      <div className="deck-footer"><img src={`${base}monetix-logo-light.svg`} crossOrigin="anonymous" alt="Monetix" /><span>03 · FROM DISCOVERY TO MEMBERSHIP</span></div>
    </div>
  );
}
