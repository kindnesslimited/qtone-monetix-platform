import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useSceneTimer } from '@/lib/video';
import qtoneMark from '@assets/qtone-mark.jpeg';

const ease = [0.22, 1, 0.36, 1] as const;


function SceneBase({ children, tone = '' }: { children: ReactNode; tone?: string }) {
  return <motion.section className={`shot ${tone}`} initial={{ opacity: 0, scale: 1.025 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 1.035 }} transition={{ duration: 0.42, ease }}>{children}</motion.section>;
}

function ShotEyebrow({ children }: { children: ReactNode }) {
  return <p className="kicker">{children}</p>;
}

export function Scene1() {
  const [beat, setBeat] = useState(0);
  useSceneTimer([
    { time: 800, callback: () => setBeat(1) },
    { time: 2500, callback: () => setBeat(2) },
    { time: 4200, callback: () => setBeat(3) },
    { time: 6100, callback: () => setBeat(4) },
    { time: 8200, callback: () => setBeat(5) },
  ]);
  return <SceneBase tone="shot--deep">
    <div className="absolute inset-0" style={{ backgroundImage: `linear-gradient(90deg, rgba(34,13,13,.99) 0%, rgba(34,13,13,.88) 37%, rgba(34,13,13,.08) 72%, rgba(34,13,13,.24) 100%), linear-gradient(0deg, rgba(24,8,8,.32), transparent 50%), url("${import.meta.env.BASE_URL}images/customer-phone_2.jpg")`, backgroundPosition: 'center', backgroundSize: 'cover' }} />
    <motion.div className="absolute right-0 top-0 h-full w-[48%]" initial={{ x: '5%', opacity: .45 }} animate={{ x: 0, opacity: 1 }} transition={{ duration: 1.1, ease }} />
    <div className="absolute left-[7%] top-[13%] z-10 w-[44%]">
      <ShotEyebrow>QTONE · everyday utility</ShotEyebrow>
      <AnimatePresence mode="wait">
        <motion.h1 key={beat < 2 ? 'a' : 'b'} className="headline mt-[3.2vmin]" initial={{ opacity: 0, y: '8%', scale: .96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: '-5%', scale: 1.02 }} transition={{ duration: .35, ease }}>
          {beat < 2 ? <>A bill<br />paid.</> : <>A new door<br /><span className="gold">opens.</span></>}
        </motion.h1>
      </AnimatePresence>
      <p className="subline mt-[2.6vmin] max-w-[34vw]">Choose a utility. Pay by mobile money. Wait for delivery.</p>
    </div>
    <motion.div className="ui-card absolute left-[8%] bottom-[12%] z-10 w-[31%] px-[2.4vmin] py-[2vmin]" initial={{ y: '14%', opacity: 0 }} animate={{ y: beat >= 1 ? 0 : '14%', opacity: beat >= 1 ? 1 : 0 }} transition={{ duration: .48, ease }}>
      <div className="flex items-center justify-between"><span className="tiny-label">Utility order</span><span className="stamp"><i className="h-[.8vmin] w-[.8vmin] rounded-full bg-[#d4d9b0]" />{beat >= 4 ? 'Delivered' : 'In progress'}</span></div>
      <div className="my-[1.6vmin] gold-line" />
      <div className="flex items-center gap-[1.2vmin]">
        <div className="flex h-[4.3vmin] w-[4.3vmin] items-center justify-center rounded-[1.2vmin] border border-[#dfc58e]/40 text-[2.2vmin] text-[#e8ce97]">E</div>
        <div><strong className="block text-[2.5vmin] font-semibold">Electricity</strong><span className="micro">Mobile money payment</span></div>
      </div>
      <div className="mt-[1.4vmin] space-y-[.55vmin]">
        {[
          ['Utility selected', 1],
          ['Mobile money payment received', 2],
          ['Service delivered', 4],
          ['QTONE access activated', 5],
        ].map(([label, stage]) => (
          <motion.div key={label} className="flex items-center justify-between rounded-[.7vmin] bg-white/[.035] px-[1vmin] py-[.65vmin]" initial={false} animate={{ opacity: beat >= Number(stage) ? 1 : .38 }} transition={{ duration: .35, ease }}>
            <span className="text-[1.65vmin] font-medium">{label}</span>
            <span className={`text-[1.5vmin] ${beat >= Number(stage) ? 'text-[#e6c77f]' : 'text-white/35'}`}>{beat >= Number(stage) ? 'Complete' : 'Next'}</span>
          </motion.div>
        ))}
      </div>
      <p className="micro mt-[.9vmin]">{beat >= 5 ? 'Successful delivery activates QTONE access' : 'Access follows successful service delivery'}</p>
    </motion.div>
    <motion.div className="absolute left-1/2 top-1/2 z-10 h-[23vmin] w-[23vmin] -translate-x-1/2 -translate-y-1/2 rounded-full border-[.35vmin] border-[#e4c37d]/85" initial={{ scale: .2, opacity: 0 }} animate={{ scale: beat >= 4 ? [1, 1.16, 4.8] : .68, opacity: beat >= 4 ? [1, 1, 0] : .7 }} transition={{ duration: beat >= 4 ? 1.25 : .8, ease, times: beat >= 4 ? [0, .26, 1] : undefined }} />
    <div className="absolute bottom-[6%] right-[7%] z-10 text-right"><span className="micro">01 / FROM CUSTOMER</span></div>
  </SceneBase>;
}

export function Scene2() {
  const [beat, setBeat] = useState(0);
  useSceneTimer([
    { time: 800, callback: () => setBeat(1) },
    { time: 2500, callback: () => setBeat(2) },
    { time: 4200, callback: () => setBeat(3) },
    { time: 6100, callback: () => setBeat(4) },
    { time: 8200, callback: () => setBeat(5) },
  ]);
  const destinations = ['Creator profiles', 'Channels', 'Posts'];
  return <SceneBase tone="shot--wine">
    <div className="absolute inset-0 opacity-40" style={{ background: 'radial-gradient(circle at 50% 48%, #79422b 0%, #3a1715 33%, #2a1110 75%)' }} />
    <div className="absolute left-[8%] top-[12%] z-10"><ShotEyebrow>02 · Membership</ShotEyebrow><h2 className="headline mt-[1.5vmin]">Delivered.<br /><span className="gold">Access on.</span></h2></div>
    <motion.div className="absolute left-[50%] top-[51%] z-10 flex h-[31vmin] w-[31vmin] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full border border-[#e6c77f]/70 bg-[#351817]/75 shadow-[0_0_9vmin_rgba(226,194,125,.12)]" initial={{ scale: .5, opacity: 0 }} animate={{ scale: beat ? 1 : .5, opacity: beat ? 1 : 0 }} transition={{ duration: .68, ease }}>
      <span className="tiny-label">QTONE access</span>
      <motion.div key={beat >= 2 ? '30' : '0'} initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: .35 }} className="my-[.2vmin] text-[12vmin] font-bold leading-none tracking-[-.09em] text-[#fff8e8]">30</motion.div>
      <span className="text-[2.7vmin] font-semibold text-[#e5cb91]">days</span>
      <div className="absolute inset-[1.6vmin] rounded-full border border-dashed border-[#e4c37d]/30" />
    </motion.div>
    <div className="absolute inset-0 z-10">
      {destinations.map((item, index) => {
        const positions = [
          { left: '14%', top: '62%', rotate: -8 },
          { right: '13%', top: '39%', rotate: 7 },
          { right: '20%', bottom: '12%', rotate: -4 },
        ];
        return <motion.div key={item} className="ui-card absolute flex items-center gap-[1.2vmin] px-[2vmin] py-[1.5vmin]" style={positions[index]} initial={{ opacity: 0, scale: .75, rotate: positions[index].rotate }} animate={{ opacity: beat >= index + 3 ? 1 : 0, scale: beat >= index + 3 ? 1 : .75 }} transition={{ duration: .45, ease }}>
          <span className="flex h-[3.2vmin] w-[3.2vmin] items-center justify-center rounded-full bg-[#d6bc7f]/15 text-[1.8vmin] text-[#e7d19e]">{String(index + 1).padStart(2, '0')}</span>
          <strong className="text-[2.4vmin] font-semibold">{item}</strong>
        </motion.div>;
      })}
    </div>
    <motion.div className="absolute left-1/2 top-1/2 z-[5] h-[49vmin] w-[49vmin] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#ddbb71]/35" animate={{ rotate: beat >= 2 ? 24 : 0, scale: beat >= 2 ? 1 : .65, opacity: beat >= 2 ? 1 : .1 }} transition={{ duration: 1.1, ease }} />
    <p className="absolute bottom-[7%] left-[8%] z-10 max-w-[41vw] subline">Access follows successful service delivery—not an unfinished payment.</p>
    <span className="absolute bottom-[6%] right-[7%] z-10 micro">02 / MEMBER ACCESS</span>
  </SceneBase>;
}

export function Scene3() {
  const [beat, setBeat] = useState(0);
  useSceneTimer([
    { time: 800, callback: () => setBeat(1) },
    { time: 2500, callback: () => setBeat(2) },
    { time: 4200, callback: () => setBeat(3) },
    { time: 6100, callback: () => setBeat(4) },
    { time: 8200, callback: () => setBeat(5) },
  ]);
  return <SceneBase tone="shot--deep">
    <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse at 42% 55%, rgba(114,62,39,.46), transparent 54%), #210d0d' }} />
    <div className="absolute left-[7%] top-[11%] z-20 w-[38%]"><ShotEyebrow>03 · Studio reports</ShotEyebrow><h2 className="headline mt-[1.5vmin]">Activity,<br />clearly <span className="gold">reported.</span></h2></div>
    <motion.div className="absolute left-[9%] top-[49%] z-10 w-[24%] rounded-[2vmin] border border-[#ead5a4]/45 bg-[#512a22] p-[2vmin]" initial={{ x: '-12%', opacity: 0 }} animate={{ x: beat ? 0 : '-12%', opacity: beat ? 1 : 0 }} transition={{ duration: .5, ease }}>
      <span className="tiny-label">Creator page</span>
      <div className="mt-[1.4vmin] flex items-center gap-[1vmin]"><div className="h-[5vmin] w-[5vmin] rounded-full bg-gradient-to-br from-[#efcf8d] to-[#7a4229]" /><div><b className="block text-[2.3vmin]">Your work</b><span className="micro">Profile · channel · post</span></div></div>
    </motion.div>
    <div className="absolute left-[38%] top-[54%] z-10 h-[1px] w-[39%] bg-[#d8b86e]/55" />
    {Array.from({ length: 7 }, (_, i) => <motion.div key={i} className="absolute z-20 h-[1.5vmin] w-[1.5vmin] rounded-full bg-[#edcf8b] shadow-[0_0_1.2vmin_rgba(237,207,139,.5)]" style={{ left: `${39 + i * 5.3}%`, top: `${49 + (i % 3) * 3.2}%` }} initial={{ x: '-4vw', opacity: 0 }} animate={{ x: beat >= 2 ? '0vw' : '-4vw', opacity: beat >= 2 ? 1 : 0 }} transition={{ delay: i * .08, duration: .4, ease }} />)}
    <motion.div className="absolute left-[47%] top-[36%] z-20 flex h-[13vmin] w-[13vmin] items-center justify-center rounded-full border border-[#edd18d]/75 bg-[#311514] text-center" initial={{ scale: .6, opacity: 0 }} animate={{ scale: beat >= 2 ? 1 : .6, opacity: beat >= 2 ? 1 : 0 }} transition={{ duration: .5, ease }}><span className="text-[2.1vmin] font-bold tracking-[.08em]">VISITS</span><i className="absolute inset-[.7vmin] rounded-full border border-dashed border-[#edd18d]/35" /></motion.div>
    <motion.div className="absolute right-[7%] top-[37%] z-10 w-[29%] rounded-[2vmin] border border-[#ebd4a1]/25 bg-[#43211d]/75 p-[2vmin]" initial={{ x: '10%', opacity: 0 }} animate={{ x: beat >= 3 ? 0 : '10%', opacity: beat >= 3 ? 1 : 0 }} transition={{ duration: .55, ease }}>
      <span className="tiny-label">Studio activity</span>
      <div className="mt-[1.5vmin] grid grid-cols-3 gap-[.8vmin]">{['Profile', 'Channel', 'Post'].map((x, i) => <div key={x} className="rounded-[1vmin] bg-[#f4e3bd]/[.07] px-[.7vmin] py-[1.25vmin] text-center"><span className="block text-[1.9vmin] font-semibold">{x}</span><span className="mt-[.45vmin] block text-[1.45vmin] text-[#cab89e]">Reported</span>{beat >= 4 && <span className="mt-[.5vmin] block text-[1.5vmin] text-[#e6c77f]">{i === 1 ? '●' : '✓'}</span>}</div>)}</div>
    </motion.div>
    <p className="absolute bottom-[9%] left-[8%] z-20 max-w-[52vw] subline">Visit reports help creators understand their audience.</p>
    <p className="absolute bottom-[6%] right-[7%] z-20 micro">Earnings estimates may change.</p>
    <motion.div className="absolute right-[13%] top-[47%] z-30 h-[4vmin] w-[4vmin] rounded-full bg-[#f2d893]" animate={{ scale: beat >= 5 ? 12 : 1, opacity: beat >= 5 ? 0 : 1 }} transition={{ duration: .7, ease }} />
  </SceneBase>;
}

export function Scene4() {
  const [beat, setBeat] = useState(0);
  useSceneTimer([
    { time: 800, callback: () => setBeat(1) },
    { time: 2500, callback: () => setBeat(2) },
    { time: 4200, callback: () => setBeat(3) },
    { time: 6100, callback: () => setBeat(4) },
    { time: 8200, callback: () => setBeat(5) },
  ]);
  return <SceneBase tone="shot--wine">
    <div className="absolute inset-0" style={{ backgroundImage: `linear-gradient(90deg, rgba(37,14,14,.98) 0%, rgba(37,14,14,.94) 30%, rgba(37,14,14,.52) 64%, rgba(37,14,14,.38) 100%), url("${import.meta.env.BASE_URL}images/creator-desktop_2.jpg")`, backgroundPosition: 'center', backgroundSize: 'cover' }} />
    <div className="absolute left-[7%] top-[13%] z-10 w-[37%]"><ShotEyebrow>04 · Creator studio</ShotEyebrow><h2 className="headline mt-[1.5vmin]">See the<br />whole <span className="gold">picture.</span></h2><p className="subline mt-[2vmin]">Your audience and earnings, clearly separated.</p></div>
    <motion.div className="ui-card absolute right-[7%] top-[13%] z-10 w-[50%] min-h-[68%] p-[2vmin]" initial={{ scale: .92, x: '7%', opacity: 0 }} animate={{ scale: beat ? 1 : .92, x: beat ? 0 : '7%', opacity: beat ? 1 : 0 }} transition={{ duration: .65, ease }}>
      <div className="flex items-center justify-between border-b border-[#eed9b2]/15 pb-[1.4vmin]"><div><span className="tiny-label">QTONE STUDIO</span><h3 className="mt-[.5vmin] text-[3vmin] font-bold tracking-[-.04em]">Creator overview</h3></div><span className="stamp">Live report</span></div>
      <div className="mt-[1.5vmin] grid grid-cols-[1.05fr_.95fr] gap-[1.4vmin]">
         <div className="rounded-[1.4vmin] bg-[#f7ead1]/[.06] p-[1.4vmin]"><span className="tiny-label">Audience · recent</span><div className="mt-[1vmin] grid grid-cols-3 gap-[.5vmin]">{['Qualified visits', 'Qualified plays', 'Different members'].map((metric) => <span key={metric} className="rounded-[.55vmin] bg-white/[.045] px-[.55vmin] py-[.6vmin] text-center text-[1.35vmin] leading-tight text-[#e6d4b5]">{metric}</span>)}</div><div className="mt-[1vmin] flex h-[13vmin] items-end gap-[.7vmin]">{[34, 52, 40, 63, 48, 76, 58, 88, 62, 96, 72, 82].map((height, i) => <motion.div key={i} className="flex-1 rounded-t-[.45vmin] bg-[#c9a564]" initial={{ height: '8%' }} animate={{ height: beat >= 2 ? `${height}%` : '8%' }} transition={{ delay: i * .04, duration: .5, ease }} />)}</div><div className="mt-[.7vmin] flex justify-between text-[1.4vmin] text-[#c9b89f]"><span>Illustrative trend</span><span>Members over time</span></div></div>
        <div className="rounded-[1.4vmin] bg-[#f7ead1]/[.06] p-[1.4vmin]"><span className="tiny-label">Earnings ledger · status is not the same as cash-out</span>{[['Estimated', '01'], ['Confirmed', '02'], ['Available', '03'], ['Reserved', '04'], ['Paid', '05']].map(([label, n], i) => <motion.div key={label} className={`mt-[.9vmin] flex items-center justify-between rounded-[.7vmin] px-[1vmin] py-[.7vmin] ${label === 'Available' ? 'bg-[#d7b76e]/15 text-[#f4d78f]' : 'bg-white/[.035]'}`} initial={{ x: '8%', opacity: 0 }} animate={{ x: beat >= i + 1 ? 0 : '8%', opacity: beat >= i + 1 ? 1 : 0 }} transition={{ duration: .3, ease }}><span className="text-[1.8vmin] font-medium">{label}</span><span className="text-[1.4vmin] text-[#c6ad84]">{n}</span></motion.div>)}</div>
      </div>
      <div className="mt-[1.2vmin] flex items-center gap-[.9vmin]"><span className="h-[.75vmin] w-[.75vmin] rounded-full bg-[#d8d5aa]" /><span className="micro">Only available earnings can be requested for cash-out.</span></div>
    </motion.div>
    <motion.div className="absolute right-[8%] top-[50%] z-20 h-[.3vmin] w-[43%] origin-left bg-[#e7c87f]" initial={{ scaleX: 0 }} animate={{ scaleX: beat >= 5 ? 1 : beat >= 2 ? .7 : 0 }} transition={{ duration: .75, ease }} />
    <span className="absolute bottom-[6%] left-[7%] z-10 micro">Views • members • estimates • available • paid</span>
    <span className="absolute bottom-[6%] right-[7%] z-10 micro">04 / CREATOR DESKTOP</span>
  </SceneBase>;
}

export function Scene5() {
  const [beat, setBeat] = useState(0);
  useSceneTimer([
    { time: 800, callback: () => setBeat(1) },
    { time: 2500, callback: () => setBeat(2) },
    { time: 4200, callback: () => setBeat(3) },
    { time: 6100, callback: () => setBeat(4) },
    { time: 8200, callback: () => setBeat(5) },
  ]);
  const channels = ['YouTube', 'Instagram', 'TikTok', 'Facebook'];
  return <SceneBase tone="shot--plum">
    <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse at 74% 50%, rgba(128,67,42,.34), transparent 38%), #311416' }} />
    <div className="absolute left-[8%] top-[16%] z-10 w-[33%]"><ShotEyebrow>05 · Connected channels</ShotEyebrow><h2 className="headline mt-[2vmin]">Bring your<br /><span className="gold">channels.</span></h2><p className="subline mt-[2.2vmin]">One studio for the public posts you can share.</p></div>
    <motion.div className="absolute left-[62%] top-[50%] z-10 h-[42vmin] w-[42vmin] -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-[#e4c37d]/38" animate={{ rotate: beat >= 2 ? 35 : 0 }} transition={{ duration: 1.6, ease }} />
    <motion.div className="ui-card absolute left-[62%] top-[50%] z-20 flex h-[18vmin] w-[24vmin] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center" initial={{ scale: .65, opacity: 0 }} animate={{ scale: beat ? 1 : .65, opacity: beat ? 1 : 0 }} transition={{ duration: .55, ease }}><span className="tiny-label">Your QTONE</span><strong className="text-[3.5vmin] font-bold">Studio</strong><div className="mt-[.6vmin] text-[1.8vmin] text-[#d9c296]">Public posts · in one place</div></motion.div>
    {channels.map((channel, i) => {
      const position = [
        { left: '47%', top: '19%' },
        { right: '12%', top: '30%' },
        { right: '13%', bottom: '22%' },
        { left: '44%', bottom: '12%' },
      ][i];
      return <motion.div key={channel} className="ui-card absolute z-20 flex min-w-[15vmin] items-center justify-center gap-[1vmin] px-[1.5vmin] py-[1.25vmin]" style={position} initial={{ scale: .65, opacity: 0, rotate: i % 2 ? 7 : -7 }} animate={{ scale: beat >= i + 1 ? 1 : .65, opacity: beat >= i + 1 ? 1 : 0, rotate: 0 }} transition={{ delay: .06 * i, duration: .42, ease }}><span className="flex h-[2.7vmin] w-[2.7vmin] items-center justify-center rounded-full border border-[#e1c78e]/50 text-[1.4vmin] text-[#edd18d]">{channel[0]}</span><strong className="text-[2vmin]">{channel}</strong></motion.div>;
    })}
    <motion.div className="absolute right-[8%] top-[45%] z-30 w-[24%] rounded-[1.4vmin] border border-[#e6ce9c]/20 bg-[#2c1111]/95 p-[1.4vmin]" initial={{ y: '12%', opacity: 0 }} animate={{ y: beat >= 3 ? 0 : '12%', opacity: beat >= 3 ? 1 : 0 }} transition={{ duration: .4, ease }}><span className="tiny-label">Public post</span><div className="mt-[.8vmin] h-[5.2vmin] rounded-[.8vmin] bg-gradient-to-br from-[#7c5434] via-[#493024] to-[#271211]" /><div className="mt-[.8vmin] flex items-center justify-between"><b className="text-[1.85vmin]">Imported when available</b><span className="text-[1.6vmin] text-[#d6c590]">→</span></div></motion.div>
    <p className="absolute bottom-[8%] left-[8%] z-20 max-w-[47vw] micro">Connect where supported. Provider access and permissions vary; only public posts returned by a provider can be imported.</p>
    <span className="absolute bottom-[6%] right-[7%] z-20 micro">05 / CHANNELS</span>
  </SceneBase>;
}

export function Scene6() {
  const [beat, setBeat] = useState(0);
  useSceneTimer([
    { time: 800, callback: () => setBeat(1) },
    { time: 2500, callback: () => setBeat(2) },
    { time: 4200, callback: () => setBeat(3) },
    { time: 6100, callback: () => setBeat(4) },
    { time: 8200, callback: () => setBeat(5) },
  ]);
  const statuses = ['Requested', 'Processing', 'Paid'];
  return <SceneBase tone="shot--deep">
    <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse at 50% 72%, rgba(138,83,47,.30), transparent 46%), #210d0d' }} />
    <div className="absolute left-[8%] top-[13%] z-10"><ShotEyebrow>06 · Payout</ShotEyebrow><h2 className="headline mt-[1.7vmin]">Verify.<br />Request.<br /><span className="gold">Track.</span></h2></div>
    <motion.div className="ui-card absolute right-[8%] top-[13%] z-10 w-[48%] p-[2.4vmin]" initial={{ x: '8%', scale: .95, opacity: 0 }} animate={{ x: beat ? 0 : '8%', scale: beat ? 1 : .95, opacity: beat ? 1 : 0 }} transition={{ duration: .58, ease }}>
      <div className="flex items-center justify-between"><div><span className="tiny-label">Payout account</span><h3 className="mt-[.4vmin] text-[3vmin] font-bold">MTN Mobile Money</h3></div><motion.div className="flex h-[5vmin] w-[5vmin] items-center justify-center rounded-full border border-[#cdd9aa]/65 text-[2.5vmin] text-[#d4ddae]" animate={{ scale: beat >= 2 ? [1, 1.14, 1] : 1 }} transition={{ duration: .5 }}>✓</motion.div></div>
      <div className="my-[1.5vmin] gold-line" />
      <div className="flex items-center justify-between"><div><span className="tiny-label">Verified number</span><p className="mt-[.6vmin] text-[3.2vmin] font-semibold tracking-[.12em]">•••• 4821</p></div><span className="stamp">Verified</span></div>
      <div className="mt-[1.7vmin] rounded-[1vmin] bg-[#f4e2bf]/[.06] px-[1.3vmin] py-[1vmin]"><span className="tiny-label">Cash-out request</span><div className="mt-[1.4vmin] flex items-center justify-between">{statuses.map((status, i) => <div className="flex items-center gap-[.7vmin]" key={status}><span className={`flex h-[2.7vmin] w-[2.7vmin] items-center justify-center rounded-full border text-[1.6vmin] ${beat >= i + 3 ? 'border-[#e4c37d] bg-[#c5a35f] text-[#2b1110]' : 'border-[#b9a584]/45 text-[#b9a584]'}`}>{beat >= i + 3 ? '✓' : i + 1}</span><span className={`text-[1.8vmin] ${beat >= i + 3 ? 'text-[#f1d58f]' : 'text-[#c8b79f]'}`}>{status}</span>{i < 2 && <span className="mx-[.2vmin] h-px w-[3.3vmin] bg-[#d3b979]/45" />}</div>)}</div></div>
      <p className="micro mt-[1.4vmin]">Request only confirmed available earnings. Paid after verified settlement.</p>
    </motion.div>
    <motion.div className="absolute left-[17%] bottom-[17%] z-10 h-[20vmin] w-[20vmin] rounded-full border border-[#e5c77e]/65" initial={{ scale: .5, opacity: 0 }} animate={{ scale: beat >= 4 ? 1.2 : .5, opacity: beat >= 4 ? .75 : 0 }} transition={{ duration: .7, ease }} />
    <p className="absolute bottom-[7%] left-[8%] z-10 max-w-[38vw] subline">Your balance stays yours to follow, step by step.</p>
    <span className="absolute bottom-[6%] right-[7%] z-10 micro">06 / VERIFIED CASH-OUT</span>
  </SceneBase>;
}

export function Scene7() {
  const [beat, setBeat] = useState(0);
  useSceneTimer([
    { time: 800, callback: () => setBeat(1) },
    { time: 2500, callback: () => setBeat(2) },
    { time: 4200, callback: () => setBeat(3) },
    { time: 6100, callback: () => setBeat(4) },
    { time: 8000, callback: () => setBeat(5) },
    { time: 9500, callback: () => setBeat(6) },
  ]);
  return <SceneBase tone="shot--deep">
    <motion.div className="absolute left-0 top-0 h-full w-1/2" initial={{ x: '-4%' }} animate={{ x: beat >= 4 ? '-8%' : 0 }} transition={{ duration: .9, ease }} style={{ backgroundImage: `linear-gradient(90deg, rgba(31,11,11,.32), rgba(31,11,11,.92)), url("${import.meta.env.BASE_URL}images/customer-phone_2.jpg")`, backgroundSize: 'cover', backgroundPosition: '58% center' }} />
    <motion.div className="absolute right-0 top-0 h-full w-1/2" initial={{ x: '4%' }} animate={{ x: beat >= 4 ? '8%' : 0 }} transition={{ duration: .9, ease }} style={{ backgroundImage: `linear-gradient(90deg, rgba(31,11,11,.92), rgba(31,11,11,.32)), url("${import.meta.env.BASE_URL}images/creator-desktop_2.jpg")`, backgroundSize: 'cover', backgroundPosition: '53% center' }} />
    <div className="absolute inset-0 bg-[#2a1110]/45" />
    <AnimatePresence mode="wait">
      {beat < 4 && <motion.div key={`phrase-${beat}`} className="absolute left-0 top-[26%] z-10 w-full text-center" initial={{ y: '12%', opacity: 0, scale: .96 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: '-8%', opacity: 0, scale: 1.04 }} transition={{ duration: .4, ease }}><p className="kicker">07 · The creator journey</p><h2 className="mt-[1.7vmin] text-[10vmin] font-bold leading-[.95] tracking-[-.075em]">{beat === 0 ? <>You make it.</> : beat === 1 ? <>You manage it.</> : beat === 2 ? <>Your profile.<br />Your posts.<br />Your audience.</> : <>Review your<br /><span className="gold">reports.</span></>}</h2></motion.div>}
    </AnimatePresence>
    <motion.div className="absolute left-1/2 top-1/2 z-20 h-[16vmin] w-[16vmin] -translate-x-1/2 -translate-y-1/2 rounded-full border-[.35vmin] border-[#e7c87f]" initial={{ scale: .2, opacity: 0 }} animate={{ scale: beat >= 4 ? [1, 2.8, 4.5] : .2, opacity: beat >= 4 ? [1, .6, 0] : 0 }} transition={{ duration: 1.3, ease, times: [0, .44, 1] }} />
    <motion.div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#2a1110]" initial={{ opacity: 0 }} animate={{ opacity: beat >= 5 ? 1 : 0 }} transition={{ duration: .5, ease }}>
      <motion.img src={qtoneMark} alt="QTONE official gold Q mark" className="mb-[1vmin] h-[31vmin] w-[31vmin] rounded-[2.8vmin] object-cover shadow-[0_1.8vmin_6vmin_rgba(0,0,0,.45)]" initial={{ scale: .82, y: '4%' }} animate={{ scale: beat >= 5 ? 1 : .82, y: beat >= 5 ? 0 : '4%' }} transition={{ duration: .65, ease }} />
      <p className="mt-[1vmin] text-center text-[3vmin] font-medium tracking-[-.025em] text-[#f5ead3]">A clearer path from utility to creator income.</p>
      <span className="mt-[2vmin] text-[1.8vmin] font-bold tracking-[.28em] text-[#d7ba7b]">QTONE</span>
    </motion.div>
    <span className="absolute bottom-[5%] right-[7%] z-40 micro">YOUR WORK. YOUR STUDIO.</span>
    <motion.div className="absolute left-1/2 top-1/2 z-40 h-[3vmin] w-[3vmin] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#e9cc87]" animate={{ scale: beat >= 6 ? 9 : 0, opacity: beat >= 6 ? 0 : 0 }} transition={{ duration: .5, ease }} />
  </SceneBase>;
}
