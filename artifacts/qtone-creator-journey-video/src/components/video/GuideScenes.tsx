import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useSceneTimer } from '@/lib/video';
import qtoneMark from '@assets/qtone-mark.jpeg';

const ease: [number, number, number, number] = [0.22, 1, 0.36, 1];
const img = (n: string) => `${import.meta.env.BASE_URL}images/guide-${n}.jpg`;

type Step = { at: number; label: string; caption: string };

function useBeats(steps: Step[]) {
  const [beat, setBeat] = useState(0);
  useSceneTimer(steps.slice(1).map((s, i) => ({ time: s.at, callback: () => setBeat(i + 1) })));
  return beat;
}

function Frame({ photo, kicker, title, steps, beat, device, children, tag }: {
  photo: string; photoSide?: 'left' | 'right'; kicker: string; title: ReactNode; steps: Step[]; beat: number;
  device: 'phone' | 'desktop'; children: ReactNode; tag?: string;
}) {
  return (
    <motion.section className="shot shot--deep" initial={{ opacity: 0, y: '3%' }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: '-3%' }} transition={{ duration: .5, ease }}>
      <motion.div className="absolute inset-x-0 top-0 h-[38%]" style={{ backgroundImage: `url("${photo}")`, backgroundSize: 'cover', backgroundPosition: 'center 30%' }} initial={{ scale: 1.12 }} animate={{ scale: 1 }} transition={{ duration: 14, ease: 'linear' }} />
      <div className="absolute inset-x-0 top-0 h-[38.2%]" style={{ background: 'linear-gradient(180deg, rgba(33,13,13,.55) 0%, rgba(33,13,13,0) 30%, rgba(33,13,13,.35) 60%, #210d0d 100%)' }} />
      <div className="absolute left-[6%] right-[6%] top-[9.5%] z-20 flex items-center justify-between">
        <span className="rounded-full bg-[#210d0d]/85 px-[2.4vmin] py-[1vmin] text-[2.7vmin] font-semibold tracking-[.08em] text-[#e6c77f]">AI-GENERATED MODEL</span>
        {tag && <span className="rounded-full bg-[#210d0d]/85 px-[2.4vmin] py-[1vmin] text-[2.7vmin] font-semibold text-[#f6ead4]">{tag}</span>}
      </div>
      <div className="absolute left-[6%] right-[6%] top-[25.5%] z-10">
        <p className="text-[3.3vmin] font-bold uppercase tracking-[.12em] text-[#e6c77f]">{kicker}</p>
        <h2 className="mt-[.8vmin] text-[7.6vmin] font-bold leading-[1] tracking-[-.04em] text-[#fff8e8]">{title}</h2>
      </div>
      <div className="absolute left-[6%] right-[6%] top-[40.5%] z-10">
        <div className="mb-[1.6vmin] flex gap-[1vmin]">{steps.map((s, i) => <motion.div key={s.label} className="h-[1.1vmin] flex-1 rounded-full" animate={{ backgroundColor: i <= beat ? '#e6c77f' : 'rgba(255,248,232,.18)' }} transition={{ duration: .4 }} />)}</div>
        <AnimatePresence mode="wait">
          <motion.p key={beat} className="mb-[2vmin] text-[4.4vmin] font-bold leading-tight text-[#f1d58f]" initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -14 }} transition={{ duration: .3, ease }}>
            <span className="mr-[1.6vmin] text-[3.4vmin] font-semibold text-[#fff8e8]/70">STEP {beat + 1}/{steps.length}</span>{steps[beat]?.label}
          </motion.p>
        </AnimatePresence>
        <div className={`rounded-[3.4vmin] border-[1vmin] border-[#120606] bg-[#f6ead4] p-[2.4vmin] text-[#2a1110] shadow-[0_3vmin_7vmin_rgba(0,0,0,.5)] ${device === 'desktop' ? 'rounded-[2vmin]' : ''}`}>
          <div className="mb-[1.6vmin] flex items-center gap-[1.4vmin]"><img src={qtoneMark} alt="" className="h-[6vmin] w-[6vmin] rounded-[1.2vmin]" /><b className="text-[3.4vmin] tracking-[.14em]">{device === 'desktop' ? 'QTONE STUDIO' : 'QTONE'}</b></div>
          {children}
        </div>
      </div>
      <div className="absolute bottom-[8%] left-[5%] right-[5%] z-20 flex justify-center">
        <AnimatePresence mode="wait">
          <motion.p key={beat} className="w-full rounded-[2.6vmin] border border-[#e6c77f]/40 bg-[#120606]/95 px-[3.6vmin] py-[2.4vmin] text-center text-[4.5vmin] font-medium leading-[1.28] text-[#fff8e8]" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: .3, ease }}>{steps[beat]?.caption}</motion.p>
        </AnimatePresence>
      </div>
    </motion.section>
  );
}

const Row = ({ on, children, hi }: { on: boolean; children: ReactNode; hi?: boolean }) => (
  <motion.div className={`mt-[1vmin] rounded-[1.6vmin] px-[2.4vmin] py-[1.2vmin] text-[3.7vmin] font-semibold leading-tight ${hi ? 'bg-[#2a1110] text-[#f1d58f]' : 'bg-[#2a1110]/[.08]'}`} initial={false} animate={{ opacity: on ? 1 : .78 }} transition={{ duration: .35, ease }}>{children}</motion.div>
);

const S1: Step[] = [
  { at: 0, label: 'Open QTONE', caption: 'What if your everyday payment could connect you to the creators you love?' },
  { at: 5000, label: 'Register or sign in', caption: 'Meet Aline. She opens QTONE and registers or signs in.' },
  { at: 10000, label: 'Verify', caption: 'She completes the verification shown — codes stay private.' },
  { at: 14000, label: 'Choose username', caption: 'She chooses her username. Her journey starts with something she already needs.' },
];
export function GuideScene1() {
  const b = useBeats(S1);
  return <Frame photo={img('member')} kicker="01 · Member · Aline" title={<>One phone.<br /><span className="gold">A new beginning.</span></>} steps={S1} beat={b} device="phone" tag="00:00–00:20">
        <Row on={b >= 1} hi={b === 1}>Phone number · demo</Row>
    <Row on={b >= 2} hi={b === 2}>Verification · ••••••</Row>
    <Row on={b >= 3} hi={b === 3}>Username · @aline</Row>
    <p className="mt-[1.4vmin] text-center text-[3.4vmin]">Your everyday payment. A new way to connect.</p>
  </Frame>;
}

const S2: Step[] = [
  { at: 0, label: 'Utilities → Airtime', caption: 'Aline chooses Utilities and selects airtime.' },
  { at: 3500, label: 'Recipient & amount', caption: 'She enters the recipient number and checks the amount.' },
  { at: 7500, label: 'Approve Mobile Money', caption: 'She approves the Mobile Money prompt on her phone.' },
  { at: 11500, label: 'Receipt & cashback', caption: 'Paid and delivered. The customer sees any cashback confirmed for this purchase.' },
  { at: 16000, label: 'Electricity · EFASHE check', caption: 'Buying electricity? QTONE checks the meter and payment in eFashe before delivery.' },
  { at: 21000, label: 'Token by SMS', caption: 'She gets one SMS of 150 characters or fewer, always with her electricity token.' },
  { at: 25500, label: 'Token & EBM if supplied', caption: 'Her token is saved in Utilities. An EBM invoice shows only when eFashe supplies one.' },
];
export function GuideScene2() {
  const b = useBeats(S2);
  return <Frame photo={img('cashback')} kicker="02 · Pay for a need" title={<>Pay for a need.<br /><span className="gold">Enjoy a little back.</span></>} steps={S2} beat={b} device="phone" tag="00:20–00:50">
    {b < 4 ? <>
      <b className="block text-[3vmin] tracking-[.12em]">UTILITIES · AIRTIME</b>
      <Row on={b >= 1} hi={b === 1}>To 07•• ••• 000 (demo) · RWF 5,000</Row>
      <Row on={b >= 2} hi={b === 2}>Mobile Money · approve on phone</Row>
      <Row on={b >= 3} hi={b === 3}>Paid · Delivered · Access on</Row>
      <motion.div className="mt-[1.4vmin] rounded-[1.6vmin] bg-[#c5a35f] p-[1.6vmin] text-center" animate={{ opacity: b >= 3 ? 1 : .75 }}><b className="text-[5vmin]">Cashback received</b><span className="block text-[3vmin] font-bold tracking-[.1em]">PURCHASE CONFIRMED</span></motion.div>
    </> : <>
      <b className="block text-[3vmin] tracking-[.12em]">UTILITIES · ELECTRICITY</b>
      <Row on hi={b === 4}>✓ Checked in eFashe · meter 04••••78</Row>
      <motion.div className="mt-[1.2vmin] rounded-[1.6vmin] bg-[#2a1110] p-[2vmin] text-[#fff8e8]" animate={{ opacity: b >= 5 ? 1 : .75 }}>
        <span className="block text-[2.8vmin] font-bold tracking-[.1em] text-[#e6c77f]">SMS · 99/150 CHARACTERS · DEMO</span>
        <span className="mt-[.8vmin] block text-[3.5vmin] leading-snug">QTONE: Electricity RWF 5,000 paid. TOKEN <b className="text-[#f1d58f]">4821-0937-5562-1048-7731</b> (41.2 kWh). Receipt in Utilities.</span>
      </motion.div>
      <Row on={b >= 6} hi={b === 6}>Utilities › token · EBM if supplied</Row>
    </>}
  </Frame>;
}

const S3: Step[] = [
  { at: 0, label: '30 days of access', caption: 'With a paid and delivered utility linked to her account, Aline receives thirty days of QTONE access.' },
  { at: 5500, label: 'Or: RWF 1,500 membership', caption: 'No utility? A one-time RWF 1,500 membership gives 30 days of access.' },
  { at: 11500, label: 'Choose a creator', caption: 'She chooses a creator, opens a channel and enjoys the available posts and videos.' },
  { at: 15500, label: 'Visit activity', caption: 'Her in-app activity appears in Creator Studio reports.' },
  { at: 19500, label: 'Studio reports', caption: 'Creators can review their activity, earnings estimates and payout status.' },
  { at: 22500, label: 'Creator earnings', caption: 'Only confirmed available earnings can be requested.' },
];
export function GuideScene3() {
  const b = useBeats(S3);
  return <Frame photo={img('enjoy')} kicker="03 · Discover" title={<>Discover the<br /><span className="gold">voices you love.</span></>} steps={S3} beat={b} device="phone" tag="00:50–01:15">
    <div className="rounded-[1.6vmin] bg-[#2a1110] p-[1.4vmin] text-center text-[#f1d58f]"><b className="text-[7vmin] leading-none">30</b><span className="ml-[1.4vmin] text-[3.4vmin] font-bold">DAYS ACCESS</span></div>
    {b === 1 ? <>
      <Row on hi>Membership · RWF 1,500 · 30 days</Row>
      <Row on>30 days · one-time payment</Row>
      <Row on>Available payment methods</Row>
      <p className="mt-[1vmin] text-[3vmin] leading-tight">Methods shown only when enabled by the admin.</p>
    </> : <>
      {['Creator profile', 'Channel', 'Post · video'].map((x, i) => <Row key={x} on={b >= 2} hi={b === i + 2}>{x}</Row>)}
      <Row on={b >= 4}>✓ Activity reported in Studio</Row>
      <p className="mt-[1vmin] text-center text-[3.2vmin]">Active access. Real discovery.</p>
    </>}
  </Frame>;
}

const S4: Step[] = [
  { at: 0, label: 'Sign in · Get started', caption: 'Now meet Eric, a creator. He signs in and chooses Get started.' },
  { at: 6000, label: 'Build profile', caption: 'He builds his profile with a name, photo, country and category.' },
  { at: 12000, label: 'Add channels', caption: 'He adds channels he owns and connects supported services. Permissions vary.' },
  { at: 19000, label: 'Publish or import', caption: 'He publishes, or imports content where permissions allow. A link is not a connection.' },
  { at: 25000, label: 'Check on phone', caption: 'He checks his profile on his phone.' },
  { at: 30000, label: 'Verify payout number', caption: 'Then he verifies his payout number. His work is easier to discover in one place.' },
];
export function GuideScene4() {
  const b = useBeats(S4);
  return <Frame photo={img('connect')} kicker="04 · Creator · Eric" title={<>Bring your work<br /><span className="gold">together.</span></>} steps={S4} beat={b} device="desktop" tag="01:15–01:50">
    <div>
      <div><Row on={b >= 1} hi={b === 1}>Eric M. · Rwanda · Music</Row></div>
      <div><Row on={b >= 2} hi={b === 2}>Channels you own</Row><Row on={b >= 3} hi={b === 3}>Publish / import*</Row><Row on={b >= 5} hi={b === 5}>Payout · •••• 4821 ✓</Row></div>
    </div>
    <p className="mt-[1.4vmin] text-[3vmin] font-bold tracking-[.1em]">CREATE • CONNECT • PUBLISH • VERIFY</p>
    <p className="text-[3vmin] leading-tight">*Where provider permissions allow. Not every external site can be embedded.</p>
  </Frame>;
}

const S5: Step[] = [
  { at: 0, label: 'Open studio', caption: 'In his studio, Eric checks activity reports, audience information and available earnings.' },
  { at: 7000, label: 'His statement', caption: 'The Studio shows estimates, confirmed balances and payout status.' },
  { at: 12000, label: 'Your statement', caption: 'His Studio shows visits, estimated earnings, confirmed balance and payout status.' },
  { at: 18000, label: 'Review first', caption: 'Only confirmed amounts available in Studio can be requested.' },
  { at: 26000, label: 'Track status', caption: 'He can see when a request is waiting, approved or paid.' },
  { at: 33000, label: 'Estimates may change', caption: 'Displayed estimates can change and do not guarantee a payout.' },
];
export function GuideScene5() {
  const b = useBeats(S5);
  return <Frame photo={img('income')} kicker="05 · Studio" title={<>See the audience.<br /><span className="gold">Understand the income.</span></>} steps={S5} beat={b} device="desktop" tag="01:50–02:30">
    <div className="grid grid-cols-3 gap-[1.2vmin] text-center">{[['Visits', 'Reported'], ['Earnings', 'Estimated'], ['Payout', 'Reviewed']].map(([l, v], i) => <div key={l} className="rounded-[1.4vmin] bg-[#2a1110]/[.08] p-[1.4vmin]"><span className="block text-[2.8vmin] leading-tight">{l}</span><motion.b className="text-[3.5vmin]" animate={{ opacity: b >= 3 || i === 0 && b >= 1 ? 1 : .7 }}>{v}</motion.b></div>)}</div>
    <Row on={b >= 2}>Administrator review · monthly</Row>
    <motion.div className="mt-[1.4vmin] rounded-[1.6vmin] bg-[#2a1110] p-[2vmin] text-center text-[#f1d58f]" animate={{ opacity: b >= 4 ? 1 : .7, scale: b >= 4 ? 1 : .94 }} transition={{ duration: .6, ease }}><span className="block text-[3.2vmin] tracking-[.06em]">YOUR STUDIO</span><b className="text-[6vmin] tracking-[-.04em]">Earnings &amp; status</b><span className="block text-[3vmin] font-bold tracking-[.16em] text-[#fff8e8]">ESTIMATES MAY CHANGE</span></motion.div>
  </Frame>;
}

const S6: Step[] = [
  { at: 0, label: 'Open Cash out', caption: 'Eric opens Cash out, enters an available whole-franc amount and submits his request.' },
  { at: 7000, label: 'Admin review', caption: 'An administrator reviews the request and confirms the payment. A request is not a payout yet.' },
  { at: 13000, label: 'Wallet credit', caption: 'Eric checks his verified Mobile Money wallet after the provider confirms the credit.' },
  { at: 18500, label: 'Optional: bank', caption: 'Optionally, he moves money to his own bank via his provider — outside QTONE, under their rules and fees.' },
  { at: 24500, label: 'QTONE', caption: 'QTONE: buy what you need, enjoy who you love, and give your creativity a place to grow.' },
];
export function GuideScene6() {
  const b = useBeats(S6);
  return <>
    <Frame photo={img('cashout')} kicker="06 · Cash out" title={<>Request. Confirm.<br /><span className="gold">Move forward.</span></>} steps={S6} beat={b} device="phone" tag="02:30–03:00">
      <b className="block text-[3vmin] tracking-[.12em]">CASH OUT · RWF</b>
      <Row on hi={b === 0}>Available amount · whole francs</Row>
      <Row on={b >= 1} hi={b === 1}>Requested → Admin approved</Row>
      <Row on={b >= 2} hi={b === 2}>Provider-confirmed wallet credit</Row>
      <Row on={b >= 3} hi={b === 3}>Optional: own bank transfer</Row>
      <p className="mt-[1.2vmin] text-[3vmin] leading-tight">Review your payout details before requesting. A verified payout account is required.</p>
    </Frame>
    <motion.div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#2a1110]" initial={{ opacity: 0 }} animate={{ opacity: b >= 4 ? 1 : 0 }} transition={{ duration: .7, ease }} style={{ pointerEvents: 'none' }}>
      <img src={qtoneMark} alt="QTONE" className="h-[44vmin] w-[44vmin] rounded-[4vmin] shadow-[0_1.8vmin_6vmin_rgba(0,0,0,.45)]" />
      <p className="mt-[4vmin] px-[6%] text-center text-[5.6vmin] font-semibold leading-tight text-[#fff8e8]">Buy what you need.<br />Enjoy who you love.<br /><span className="gold">Give your creativity a place to grow.</span></p>
      <span className="mt-[4vmin] px-[6%] text-center text-[2.9vmin] font-semibold tracking-[.12em] text-[#d7ba7b]">SIGA ART RWANDA LTD · AVAILABILITY AND TERMS APPLY</span>
    </motion.div>
  </>;
}
