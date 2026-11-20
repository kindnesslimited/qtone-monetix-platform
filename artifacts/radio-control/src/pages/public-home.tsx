import { Link } from 'wouter';
import { ArrowDown, ArrowRight, AudioLines, Check, CircleDollarSign, Headphones, Radio, UsersRound } from 'lucide-react';
import { PublicLayout, usePublicCopy } from '@/components/public-site';

export default function PublicHomePage() {
  const heroEyebrow = usePublicCopy(/home\.heroEyebrow/i, 'A home for broadcaster-led growth');
  const heroTitle = usePublicCopy(/home\.heroHeadline/i, 'Your broadcast.\nYour people.\nMore possibility.');
  const heroDescription = usePublicCopy(/home\.heroSummary/i, 'Monetix helps radio and TV stations connect live broadcasts with listeners, shape market-fit access, and build stronger audience relationships.');
  const listenerCta = usePublicCopy(/home\.listenerCta/i, 'Find a radio station');
  const ownerCta = usePublicCopy(/home\.ownerCta/i, 'I run a station');
  const listenerTitle = usePublicCopy(/home\.listenerChoiceTitle/i, 'Find your station');
  const listenerCopy = usePublicCopy(/home\.listenerChoiceCopy/i, 'Browse available radio stations and open a station’s listener page.');
  const ownerChoiceTitle = usePublicCopy(/home\.ownerChoiceTitle/i, 'Make your next move');
  const ownerChoiceCopy = usePublicCopy(/home\.ownerChoiceCopy/i, 'Tell us about your station and request to join Monetix.');
  const storyTitle = usePublicCopy(/home\.storyTitle/i, 'Start with the signal.\nGrow from there.');
  const storySummary = usePublicCopy(/home\.storySummary/i, 'One clear listener experience, with room to build the business around it—on your terms.');
  const marketTitle = usePublicCopy(/home\.marketTitle/i, 'Different markets.\nA more useful setup.');
  const marketSummary = usePublicCopy(/home\.marketSummary/i, 'Payment options and prices are configured for each station and supported market. Listener access details are shown on the station page before they proceed.');
  const ownerSectionTitle = usePublicCopy(/home\.ownerSectionTitle/i, 'Good launches\nstart with a conversation.');
  const ownerSectionSummary = usePublicCopy(/home\.ownerSectionSummary/i, 'Tell us what you broadcast, where you operate, and how people listen today.');
  const closeTitle = usePublicCopy(/home\.closeTitle/i, 'Let’s make your\nbroadcast easier to find.');
  const pillars = [
    { number: '01', title: usePublicCopy(/home\.pillar1Title/i, 'Keep your station yours'), copy: usePublicCopy(/home\.pillar1Copy/i, 'Your name, identity and voice stay at the centre. Monetix gives people a clear way to find and listen to your broadcast.'), icon: Radio },
    { number: '02', title: usePublicCopy(/home\.pillar2Title/i, 'Connect the live signal'), copy: usePublicCopy(/home\.pillar2Copy/i, 'Bring an existing radio stream to a listener page. Stream hosting and availability remain with the station’s streaming provider.'), icon: AudioLines },
    { number: '03', title: usePublicCopy(/home\.pillar3Title/i, 'Set access for your market'), copy: usePublicCopy(/home\.pillar3Copy/i, 'For configured radio services, listeners can pay in supported local currencies and payment methods. Availability and terms are set up per station.'), icon: CircleDollarSign },
    { number: '04', title: usePublicCopy(/home\.pillar4Title/i, 'Build a closer audience'), copy: usePublicCopy(/home\.pillar4Copy/i, 'Membership, paid recordings, audience reporting and sponsor offers can be explored as configured services—not assumed features.'), icon: UsersRound },
  ];
  const step1Title = usePublicCopy(/home\.step1Title/i, 'Tell us what you broadcast');
  const step1Copy = usePublicCopy(/home\.step1Copy/i, 'Radio or TV, where you operate, and how people listen today.');
  const step2Title = usePublicCopy(/home\.step2Title/i, 'Agree what is in scope');
  const step2Copy = usePublicCopy(/home\.step2Copy/i, 'Review streaming, local access and any additional configured services.');
  const step3Title = usePublicCopy(/home\.step3Title/i, 'Prepare and publish');
  const step3Copy = usePublicCopy(/home\.step3Copy/i, 'Confirm station details, test the listener path and share your page.');
  return <PublicLayout>
    <main>
      <section className="monetix-hero">
        <div className="monetix-hero-copy">
          <span className="public-eyebrow"><i /> {heroEyebrow}</span>
          <h1 style={{ whiteSpace: 'pre-line' }} data-testid="text-home-headline">{heroTitle}</h1>
          <p>{heroDescription}</p>
          <div className="monetix-hero-actions">
            <Link href="/radio" className="monetix-button button-deep">{listenerCta} <ArrowRight size={16} /></Link>
            <Link href="/for-stations" className="monetix-button button-outline">{ownerCta} <ArrowRight size={16} /></Link>
          </div>
          <div className="hero-trust"><span><Check size={14} /> Keep your station branding</span><span><Check size={14} /> Start with the services you need</span></div>
        </div>
        <div className="hero-signal-art" aria-label="Illustration of a live broadcast signal">
          <div className="signal-orbit orbit-one" /><div className="signal-orbit orbit-two" /><div className="signal-orbit orbit-three" />
          <div className="signal-disc"><AudioLines size={55} strokeWidth={1.35} /><span>ON AIR<br />YOUR WAY</span></div>
          <div className="signal-tag tag-live"><i /> LIVE BROADCAST</div>
          <div className="signal-tag tag-community"><UsersRound size={15} /> LISTENER COMMUNITY</div>
          <div className="hero-art-caption"><span>MONETIX / 01</span><span>CREATE. CONNECT. EARN.</span></div>
        </div>
        <a className="hero-scroll" href="#how-it-works"><ArrowDown size={14} /> Explore the model</a>
      </section>

      <section className="audience-choice" aria-label="Choose your path">
        <div className="choice-intro"><span className="public-eyebrow">TWO WAYS IN</span><h2>Here for the broadcast<br />or behind the mic?</h2></div>
        <Link href="/radio" className="choice-panel choice-listener"><span className="choice-index">FOR LISTENERS / 01</span><Headphones size={23} /><h3>{listenerTitle}</h3><p>{listenerCopy}</p><span className="choice-action">Explore radio <ArrowRight size={16} /></span></Link>
        <Link href="/for-stations" className="choice-panel choice-owner"><span className="choice-index">FOR MEDIA OWNERS / 02</span><UsersRound size={23} /><h3>{ownerChoiceTitle}</h3><p>{ownerChoiceCopy}</p><span className="choice-action">Apply as a broadcaster <ArrowRight size={16} /></span></Link>
      </section>

      <section className="service-story" id="how-it-works">
        <div className="story-heading"><span className="public-eyebrow">A PRACTICAL MEDIA PARTNER</span><h2 style={{ whiteSpace: 'pre-line' }}>{storyTitle}</h2><p>{storySummary}</p></div>
        <div className="pillar-list">{pillars.map(({ number, title, copy, icon: Icon }) => <article className="pillar-row" key={number}><span className="pillar-number">{number}</span><span className="pillar-icon"><Icon size={19} /></span><div><h3>{title}</h3><p>{copy}</p></div><ArrowRight className="pillar-arrow" size={17} /></article>)}</div>
        <div className="configured-note"><span>IMPORTANT DISTINCTION</span><p>Some services depend on station setup, local payment availability and agreed terms. Monetix does not promise station income or imply that every option is already active.</p></div>
      </section>

      <section className="market-band">
        <div className="market-mark"><span>RW</span><span>TZ</span></div>
         <div><span className="public-eyebrow">BUILT AROUND LOCAL CONTEXT</span><h2 style={{ whiteSpace: 'pre-line' }}>{marketTitle}</h2></div>
         <p>{marketSummary}</p>
        <Link href="/radio" className="market-link">See available stations <ArrowRight size={15} /></Link>
      </section>

      <section className="launch-section">
         <div className="launch-title"><span className="public-eyebrow">A CLEAR WAY TO BEGIN</span><h2 style={{ whiteSpace: 'pre-line' }}>{ownerSectionTitle}</h2><p>{ownerSectionSummary}</p><Link className="monetix-button button-deep" href="/for-stations">Apply as a broadcaster <ArrowRight size={16} /></Link></div>
        <ol className="launch-steps">
          <li><span>01</span><div><strong>{step1Title}</strong><p>{step1Copy}</p></div></li>
          <li><span>02</span><div><strong>{step2Title}</strong><p>{step2Copy}</p></div></li>
          <li><span>03</span><div><strong>{step3Title}</strong><p>{step3Copy}</p></div></li>
        </ol>
      </section>

      <section className="public-close">
         <div><span className="public-eyebrow">THE NEXT STEP IS YOURS</span><h2 style={{ whiteSpace: 'pre-line' }}>{closeTitle}</h2></div>
        <div className="close-actions"><Link href="/radio" className="monetix-button button-cream">Browse radio <ArrowRight size={16} /></Link><Link href="/for-stations" className="close-contact">For station owners <ArrowRight size={14} /></Link></div>
      </section>
    </main>
  </PublicLayout>;
}
