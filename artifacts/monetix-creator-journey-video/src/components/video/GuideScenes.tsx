import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useSceneTimer } from '@/lib/video';

const ease: [number, number, number, number] = [0.22, 1, 0.36, 1];
const img = (n: string) => `${import.meta.env.BASE_URL}images/guide-${n}.jpg`;
const logo = `${import.meta.env.BASE_URL}monetix-logo.svg`;

type Step = { at: number; label: string; caption: string };

function useBeats(steps: Step[]) {
  const [beat, setBeat] = useState(0);
  useSceneTimer(steps.slice(1).map((s, i) => ({ time: s.at, callback: () => setBeat(i + 1) })));
  return beat;
}

function Frame({ photo, kicker, title, steps, beat, device, children, tag }: {
  photo: string; kicker: string; title: ReactNode; steps: Step[]; beat: number;
  device: 'phone' | 'desktop'; children: ReactNode; tag?: string;
}) {
  return (
    <motion.section className="shot shot--deep" initial={{ opacity: 0, y: '3%' }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: '-3%' }} transition={{ duration: .5, ease }}>
      <motion.div className="absolute inset-x-0 top-0 h-[38%]" style={{ backgroundImage: `url("${photo}")`, backgroundSize: 'cover', backgroundPosition: 'center 30%', filter: 'saturate(.85)' }} initial={{ scale: 1.12 }} animate={{ scale: 1 }} transition={{ duration: 14, ease: 'linear' }} />
      <div className="absolute inset-x-0 top-0 h-[38.2%]" style={{ background: 'linear-gradient(180deg, rgba(7,33,26,.6) 0%, rgba(7,33,26,0) 30%, rgba(7,33,26,.4) 60%, #07211a 100%)' }} />
      <div className="absolute left-[6%] right-[6%] top-[9.5%] z-20 flex items-center justify-end">
        {tag && <span className="rounded-full bg-[#07211a]/85 px-[2.4vmin] py-[1vmin] text-[2.7vmin] font-semibold text-[#f3f8f4]">{tag}</span>}
      </div>
      <div className="absolute left-[6%] right-[6%] top-[25.5%] z-10">
        <p className="text-[3.3vmin] font-bold uppercase tracking-[.12em] text-[#9fe0b8]">{kicker}</p>
        <h2 className="mt-[.8vmin] text-[7.6vmin] font-bold leading-[1] tracking-[-.04em] text-[#f3f8f4]" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>{title}</h2>
      </div>
      <div className="absolute left-[6%] right-[6%] top-[40.5%] z-10">
        <div className="mb-[1.6vmin] flex gap-[1vmin]">{steps.map((s, i) => <motion.div key={s.label} className="h-[1.1vmin] flex-1 rounded-full" animate={{ backgroundColor: i <= beat ? '#9fe0b8' : 'rgba(243,248,244,.18)' }} transition={{ duration: .4 }} />)}</div>
        <AnimatePresence mode="wait">
          <motion.p key={beat} className="mb-[2vmin] text-[4.4vmin] font-bold leading-tight text-[#c8f0d6]" initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -14 }} transition={{ duration: .3, ease }}>
            <span className="mr-[1.6vmin] text-[3.4vmin] font-semibold text-[#f3f8f4]/70">STEP {beat + 1}/{steps.length}</span>{steps[beat]?.label}
          </motion.p>
        </AnimatePresence>
        <div className={`border-[1vmin] border-[#04140f] bg-[#f3f8f4] p-[2.4vmin] text-[#0c3c2d] shadow-[0_3vmin_7vmin_rgba(0,0,0,.5)] ${device === 'desktop' ? 'rounded-[2vmin]' : 'rounded-[3.4vmin]'}`}>
          <div className="mb-[1.6vmin] flex items-center justify-between"><img src={logo} alt="Monetix" className="h-[6.4vmin]" /><b className="text-[2.8vmin] tracking-[.14em]">{device === 'desktop' ? 'STUDIO' : 'MEMBER'}</b></div>
          {children}
        </div>
      </div>
      <div className="absolute bottom-[8%] left-[5%] right-[5%] z-20 flex justify-center">
        <AnimatePresence mode="wait">
          <motion.p key={beat} className="w-full rounded-[2.6vmin] border border-[#9fe0b8]/40 bg-[#04140f]/95 px-[3.6vmin] py-[2.4vmin] text-center text-[4.5vmin] font-medium leading-[1.28] text-[#f3f8f4]" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: .3, ease }}>{steps[beat]?.caption}</motion.p>
        </AnimatePresence>
      </div>
    </motion.section>
  );
}

const Row = ({ on, children, hi }: { on: boolean; children: ReactNode; hi?: boolean }) => (
  <motion.div className={`mt-[1vmin] rounded-[1.6vmin] px-[2.4vmin] py-[1.2vmin] text-[3.7vmin] font-semibold leading-tight ${hi ? 'bg-[#0c3c2d] text-[#c8f0d6]' : 'bg-[#0c3c2d]/[.08]'}`} initial={false} animate={{ opacity: on ? 1 : .78 }} transition={{ duration: .35, ease }}>{children}</motion.div>
);

const S1: Step[] = [
  { at: 0, label: 'Open Monetix', caption: 'What if one small membership could connect you to the creators you love?' },
  { at: 5000, label: 'Register or sign in', caption: 'Meet Aline. She opens Monetix and registers or signs in.' },
  { at: 10000, label: 'Verify', caption: 'She completes the verification shown — codes stay private.' },
  { at: 14000, label: 'Choose username', caption: 'She chooses her username. Next: a 30-day membership.' },
];
export function GuideScene1() {
  const b = useBeats(S1);
  return <Frame photo={img('member')} kicker="01 · Member · Aline" title={<>One phone.<br /><span className="gold">Your creators.</span></>} steps={S1} beat={b} device="phone" tag="00:00–00:20">
    <Row on={b >= 1} hi={b === 1}>Phone or email · demo</Row>
    <Row on={b >= 2} hi={b === 2}>Verification · ••••••</Row>
    <Row on={b >= 3} hi={b === 3}>Username · @aline</Row>
    <p className="mt-[1.4vmin] text-center text-[3.4vmin]">Create. Connect. Earn.</p>
  </Frame>;
}

const S2: Step[] = [
  { at: 0, label: 'Choose membership', caption: 'Aline opens Membership. Access lasts 30 days from a confirmed payment.' },
  { at: 6000, label: 'Card or PayPal · €0.50', caption: 'By Stripe card or PayPal, a 30-day membership is €0.50.' },
  { at: 12000, label: 'Tanzania · BeSoft', caption: 'In Tanzania, she can pay 500 TZS for 30 days with BeSoft mobile money.' },
  { at: 18000, label: 'Rwanda · BeSoft · 1,500 RWF', caption: 'In Rwanda, she can pay 1,500 RWF for 30 days with BeSoft Mobile Money.' },
  { at: 23000, label: 'Paid · access on', caption: 'Payment confirmed. Her 30-day member access is now active.' },
];
export function GuideScene2() {
  const b = useBeats(S2);
  return <Frame photo={img('cashback')} kicker="02 · Join" title={<>Join for<br /><span className="gold">30 days.</span></>} steps={S2} beat={b} device="phone" tag="00:20–00:50">
    <b className="block text-[3vmin] tracking-[.12em]">MEMBERSHIP · 30 DAYS</b>
    <Row on={b >= 1} hi={b === 1}>Card (Stripe) · PayPal · €0.50</Row>
    <Row on={b >= 2} hi={b === 2}>Tanzania · BeSoft · 500 TZS</Row>
    <Row on={b >= 3} hi={b === 3}>Rwanda · BeSoft · 1,500 RWF</Row>
    <motion.div className="mt-[1.4vmin] rounded-[1.6vmin] bg-[#0c3c2d] p-[1.6vmin] text-center text-[#c8f0d6]" animate={{ opacity: b >= 4 ? 1 : .55, scale: b >= 4 ? 1 : .96 }}><b className="text-[6vmin]">ACCESS ON</b><span className="block text-[3vmin] font-bold tracking-[.1em]">30 DAYS · PAID MEMBER</span></motion.div>
  </Frame>;
}

const S3: Step[] = [
  { at: 0, label: '30-day access', caption: 'Members join for 30 days and discover creators in one place.' },
  { at: 5500, label: 'Choose a creator', caption: 'Aline opens creator profiles, channels and posts or videos inside Monetix.' },
  { at: 11500, label: 'Explore creators', caption: 'Aline opens profiles, channels and posts inside Monetix.' },
  { at: 15500, label: 'Activity reports', caption: 'Creators can review their in-app activity in Studio.' },
  { at: 19500, label: 'Your access', caption: 'Member access and visit reports are available in the app.' },
];
export function GuideScene3() {
  const b = useBeats(S3);
  return <Frame photo={img('enjoy')} kicker="03 · Discover" title={<>Find creators.<br /><span className="gold">Enjoy their work.</span></>} steps={S3} beat={b} device="phone" tag="00:50–01:15">
    {['Creator profile', 'Channel', 'Post · video'].map((x, i) => <Row key={x} on hi={b === i && i === 0}>{x}</Row>)}
      <Row on={b >= 2} hi={b >= 2 && b <= 3}>✓ Visit activity recorded</Row>
    <Row on={b >= 4} hi={b === 4}>✕ Self · admin · bot · unpaid</Row>
  </Frame>;
}

const S4: Step[] = [
  { at: 0, label: 'Sign in · start', caption: 'Now meet Eric, a creator. He signs in to Monetix Studio.' },
  { at: 6000, label: 'Build profile', caption: 'He builds his profile with a name, photo, country and category.' },
  { at: 12000, label: 'Add channels', caption: 'He adds channels he owns and connects supported services. Permissions vary.' },
  { at: 19000, label: 'Publish', caption: 'He publishes posts and videos members can open inside Monetix.' },
  { at: 25000, label: 'Check on phone', caption: 'He checks his profile on his phone, as members will see it.' },
  { at: 30000, label: 'Verify payout details', caption: 'Then he verifies his payout details for manual transfers.' },
];
export function GuideScene4() {
  const b = useBeats(S4);
  return <Frame photo={img('connect')} kicker="04 · Creator · Eric" title={<>Bring your work<br /><span className="gold">together.</span></>} steps={S4} beat={b} device="desktop" tag="01:15–01:50">
    <Row on={b >= 1} hi={b === 1}>Eric M. · Music</Row>
    <Row on={b >= 2} hi={b === 2}>Channels you own</Row>
    <Row on={b >= 3} hi={b === 3}>Posts · videos</Row>
    <Row on={b >= 4} hi={b === 4}>Mobile preview ✓</Row>
    <Row on={b >= 5} hi={b === 5}>Payout · •••• 4821 ✓</Row>
    <p className="mt-[1.4vmin] text-[3vmin] leading-tight">Supported connections only. Provider permissions vary.</p>
  </Frame>;
}

const S5: Step[] = [
  { at: 0, label: 'Open studio', caption: 'In his studio, Eric sees visit reports, estimated earnings and payment status.' },
  { at: 7000, label: 'Estimates may change', caption: 'Dashboard estimates are not guaranteed income.' },
  { at: 12000, label: 'Monthly review', caption: 'An administrator reviews the statement before recording any payments.' },
  { at: 18000, label: 'Check payment status', caption: 'Eric can see what is estimated, confirmed, paid or still pending.' },
  { at: 26000, label: 'Request payment', caption: 'He requests a payout only when an amount is confirmed and available.' },
  { at: 33000, label: 'Not a promise', caption: 'Displayed estimates can change and do not guarantee a payout.' },
];
export function GuideScene5() {
  const b = useBeats(S5);
  return <Frame photo={img('income')} kicker="05 · Studio" title={<>See your reports.<br /><span className="gold">Review your earnings.</span></>} steps={S5} beat={b} device="desktop" tag="01:50–02:30">
    <div className="grid grid-cols-3 gap-[1.2vmin] text-center">{[['Visits', 'Reported'], ['Earnings', 'Estimated'], ['Payment', 'Reviewed']].map(([l, v], i) => <div key={l} className="rounded-[1.4vmin] bg-[#0c3c2d]/[.08] p-[1.4vmin]"><span className="block text-[2.8vmin] leading-tight">{l}</span><motion.b className="text-[3.5vmin]" animate={{ opacity: b >= 3 || (i === 0 && b >= 1) ? 1 : .6 }}>{v}</motion.b></div>)}</div>
    <Row on={b >= 2} hi={b === 2}>Administrator review · monthly</Row>
    <motion.div className="mt-[1.4vmin] rounded-[1.6vmin] bg-[#0c3c2d] p-[2vmin] text-center text-[#c8f0d6]" animate={{ opacity: b >= 4 ? 1 : .6, scale: b >= 4 ? 1 : .94 }} transition={{ duration: .6, ease }}><span className="block text-[3.2vmin] tracking-[.06em]">YOUR MONETIX STUDIO</span><b className="text-[6vmin] tracking-[-.04em]">Earnings &amp; status</b><span className="block text-[3vmin] font-bold tracking-[.16em] text-[#f3f8f4]">ESTIMATES MAY CHANGE</span></motion.div>
  </Frame>;
}

const S6: Step[] = [
  { at: 0, label: 'Estimate held', caption: 'Eric’s monthly estimate is held. It is not immediately withdrawable.' },
  { at: 7000, label: 'Held 30 days', caption: 'Collections are held for 30 days before any distribution.' },
  { at: 13000, label: 'Monthly admin review', caption: 'Each month an administrator reviews the report and payment records.' },
  { at: 18500, label: 'Manual transfer · evidence', caption: 'The admin sends a manual transfer and records the actual transfer evidence.' },
  { at: 24500, label: 'Monetix', caption: 'Monetix: join, discover creators and review your reports in Studio.' },
];
export function GuideScene6() {
  const b = useBeats(S6);
  return <>
    <Frame photo={img('cashout')} kicker="06 · Monthly payout" title={<>Held. Reviewed.<br /><span className="gold">Transferred.</span></>} steps={S6} beat={b} device="phone" tag="02:30–03:00">
      <b className="block text-[3vmin] tracking-[.12em]">EARNINGS · STATUS</b>
      <Row on hi={b === 0}>Estimated · held</Row>
      <Row on={b >= 1} hi={b === 1}>30-day collection hold</Row>
      <Row on={b >= 2} hi={b === 2}>Monthly admin review</Row>
      <Row on={b >= 3} hi={b === 3}>Manual transfer · evidence recorded</Row>
      <p className="mt-[1.2vmin] text-[3vmin] leading-tight">Paid only after the actual transfer is recorded.</p>
    </Frame>
    <motion.div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#f3f8f4]" initial={{ opacity: 0 }} animate={{ opacity: b >= 4 ? 1 : 0 }} transition={{ duration: .7, ease }} style={{ pointerEvents: 'none' }}>
      <img src={logo} alt="Monetix" className="w-[78vmin]" />
       <p className="mt-[6vmin] px-[6%] text-center text-[5.6vmin] font-semibold leading-tight text-[#0c3c2d]">Join for 30 days.<br />Enjoy who you love.<br /><span className="text-[#2f7a57]">Review your reports.</span></p>
      <span className="mt-[5vmin] px-[6%] text-center text-[2.9vmin] font-semibold tracking-[.12em] text-[#2f7a57]">ILLUSTRATIVE FIGURES · AVAILABILITY AND TERMS APPLY</span>
    </motion.div>
  </>;
}
