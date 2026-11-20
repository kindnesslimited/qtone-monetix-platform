import { useEffect, useState } from 'react';
import { Download, Eye, FileText, Presentation, FileType2, X } from 'lucide-react';
import './brochure.css';

type Brand = 'qtone' | 'monetix';
type Lang = 'en' | 'rw';
type Doc = { file: string; title: string; note: string };

const fileUrl = (brand: Brand, file: string, inline = false) =>
  `/api/brochures/${brand}/${encodeURIComponent(file)}${inline ? '?inline=1' : ''}`;

const QTONE: Record<Lang, { label: string; docs: Doc[] }> = {
  en: { label: 'English', docs: [
    { file: 'QTONE_Member_Creator_Guide_and_Advertising_Script.pdf', title: 'Member & Creator Guide', note: 'Step-by-step illustrated guide and advertising script.' },
    { file: 'QTONE-Rwanda-Creator-Economy.docx', title: 'Rwanda Creator Economy', note: 'Editable document for partners.' },
    { file: 'QTONE-Rwanda-Creator-Economy.pptx', title: 'Rwanda Creator Economy', note: 'Slide deck for meetings.' },
    { file: 'QTONE-Government-Youth-Opportunity-Brief.pdf', title: 'Government Youth Opportunity Brief', note: 'Short brief on youth income and skills.' },
  ] },
  rw: { label: 'Kinyarwanda', docs: [
    { file: 'QTONE-Ubukungu-Bw-Abahanzi.pdf', title: 'Ubukungu bw’abahanzi', note: 'Inyandiko yuzuye, isomwa cyangwa icapwa.' },
    { file: 'QTONE-Ubukungu-Bw-Abahanzi.docx', title: 'Ubukungu bw’abahanzi', note: 'Inyandiko ishobora guhindurwa.' },
    { file: 'QTONE-Ubukungu-Bw-Abahanzi.pptx', title: 'Ubukungu bw’abahanzi', note: 'Slides zo kwerekana mu nama.' },
    { file: 'QTONE-Amahirwe-Y-Urubyiruko.pdf', title: 'Amahirwe y’urubyiruko', note: 'Incamake ku mahirwe y’urubyiruko.' },
  ] },
};
const MONETIX_GUIDE = 'Monetix_Member_Creator_Guide.pdf';
const MONETIX: Doc[] = [
  { file: MONETIX_GUIDE, title: 'Member & Creator Guide', note: '7 pages. Current policy: paid membership, monthly 50/25/25 split.' },
  { file: 'Monetix-Business-Overview.pdf', title: 'Business Overview (legacy)', note: 'Legacy business material, not current policy.' },
  { file: 'Monetix-Business-Overview.docx', title: 'Business Overview (legacy)', note: 'Legacy business material, not current policy.' },
  { file: 'Monetix-Business-Overview.pptx', title: 'Business Overview (legacy)', note: 'Legacy business material, not current policy.' },
];

function ext(file: string) { return file.split('.').pop()!.toUpperCase(); }
function Icon({ file }: { file: string }) {
  const e = ext(file);
  return e === 'PPTX' ? <Presentation size={20}/> : e === 'DOCX' ? <FileType2 size={20}/> : <FileText size={20}/>;
}

export function BrochurePage({ monetix }: { monetix: boolean }) {
  const brand: Brand = monetix ? 'monetix' : 'qtone';
  const [lang, setLang] = useState<Lang>('en');
  const [preview, setPreview] = useState<string | null>(null);
  const docs = monetix ? MONETIX : QTONE[lang].docs;

  useEffect(() => {
    const prevTitle = document.title;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const prevDesc = meta?.getAttribute('content') ?? null;
    document.title = monetix ? 'Brochure — Monetix' : 'Brochure — QTONE';
    meta?.setAttribute('content', monetix
      ? 'Watch the Monetix member and creator guide or download the 7-page PDF.'
      : 'Download the QTONE Rwanda creator economy brochure in English or Kinyarwanda.');
    return () => { document.title = prevTitle; if (meta && prevDesc !== null) meta.setAttribute('content', prevDesc); };
  }, [monetix]);

  useEffect(() => { setPreview(null); }, [lang]);

  return <div className={`brochure brochure-${brand}`} data-testid="page-brochure">
    <section className="brochure-hero">
      <div className="brochure-hero-copy">
        <div className="eyebrow">BROCHURE</div>
        {monetix ? <>
          <h1>Your <em>Monetix guide.</em></h1>
          <p>Monetix is a paid membership: members pay for 30-day access and explore creators' connected channels. Monthly earnings are reviewed by administrators before any payments are recorded.</p>
          <p>
            <a className="button button-outline" href="#monetix-guide-video" data-testid="link-watch-guide">Watch guide</a>{' '}
            <a className="button button-outline" href={fileUrl(brand, MONETIX_GUIDE)} download={MONETIX_GUIDE} data-testid="link-download-guide">Download PDF</a>
          </p>
        </> : <>
          <h1>Your <em>QTONE guide.</em></h1>
          <p>Watch the video or read the illustrated guide. Learn how to join, buy utilities, earn rewards and request a cash-out.</p>
          <p>
            <a className="button button-outline" href="#qtone-guide-video">Watch guide</a>{' '}
            <a className="button button-outline" href={fileUrl(brand, 'QTONE_Member_Creator_Guide_and_Advertising_Script.pdf')}>Download PDF</a>
          </p>
        </>}
      </div>
      <img className="brochure-cover" src={fileUrl(brand, 'cover.jpg', true)} alt={monetix ? 'Monetix brochure cover' : 'QTONE brochure cover'} data-testid="img-brochure-cover"/>
    </section>

    {!monetix && <section className="brochure-facts" aria-label="Key facts">
      <div><strong>Creator earnings</strong><span>Your account displays the activity reports, earnings and payout status available to you.</span></div>
      <div><strong>Targets, not guarantees</strong><span>Audience and revenue figures in the brochure are planning targets. Rewards depend on actual eligible sales and qualified views in each period.</span></div>
      <div><strong>SIGA ART RWANDA LTD</strong><span>is the company selling the QTONE project in Rwanda.</span></div>
    </section>}

    {monetix && <section className="brochure-facts" aria-label="Key facts">
      <div><strong>Paid membership</strong><span>Revenue comes from member passes, not utilities.</span></div>
      <div><strong>Qualified visits</strong><span>Visit reports, estimates, confirmed balances and payment status appear in your creator account.</span></div>
      <div><strong>No guaranteed income</strong><span>Estimates can change. Administrators review monthly statements before payments are recorded.</span></div>
    </section>}
    {monetix && <section className="brochure-guide-video" id="monetix-guide-video" aria-label="Monetix video guide">
      <h2>Watch the member & creator guide</h2>
      <iframe src="/monetix-creator-journey-video/" title="Monetix phone-readable member and creator guide" loading="lazy" allow="autoplay; fullscreen" allowFullScreen/>
      <a className="button button-outline" href="/monetix-creator-journey-video/" target="_blank" rel="noreferrer">Open video guide</a>
    </section>}
    {!monetix && <section className="brochure-guide-video" id="qtone-guide-video" aria-label="QTONE video guide">
      <h2>Watch the member & creator guide</h2>
      <iframe src="/qtone-creator-journey-video/" title="QTONE phone-readable member and creator guide"
        loading="lazy" allow="autoplay; fullscreen" allowFullScreen/>
      <a className="button button-outline" href="/qtone-creator-journey-video/" target="_blank" rel="noreferrer">Open video guide</a>
    </section>}
    <section className="brochure-files">
      <div className="brochure-files-head">
        <h2>{!monetix && lang === 'rw' ? 'Kuramo inyandiko' : 'Download files'}</h2>
        {!monetix && <div className="brochure-lang" role="tablist" aria-label="Language">
          {(['en', 'rw'] as Lang[]).map(l => <button key={l} role="tab" aria-selected={lang === l} className={lang === l ? 'active' : ''} onClick={() => setLang(l)} data-testid={`button-lang-${l}`}>{QTONE[l].label}</button>)}
        </div>}
      </div>
      <ul>
        {docs.map(d => <li key={d.file} className="brochure-file" data-testid={`row-brochure-${d.file}`}>
          <span className="brochure-file-icon"><Icon file={d.file}/></span>
          <span className="brochure-file-copy"><strong>{d.title}</strong><small>{ext(d.file)} · {d.note}</small></span>
          <span className="brochure-file-actions">
            {ext(d.file) === 'PDF' && <button type="button" className="button button-outline small-button" onClick={() => setPreview(p => p === d.file ? null : d.file)} aria-pressed={preview === d.file} aria-controls="brochure-pdf-preview" data-testid={`button-preview-${d.file}`}><Eye size={15}/> {preview === d.file ? (lang === 'rw' && !monetix ? 'Funga' : 'Close') : (lang === 'rw' && !monetix ? 'Reba' : 'Preview')}</button>}
            <a className="button button-gold small-button" href={fileUrl(brand, d.file)} download={d.file} data-testid={`link-download-${d.file}`}><Download size={15}/> {lang === 'rw' && !monetix ? 'Kuramo' : 'Download'}</a>
          </span>
        </li>)}
      </ul>
    </section>

    {preview && <section className="brochure-preview" id="brochure-pdf-preview" aria-label="PDF preview">
      <div><strong>{preview}</strong><button type="button" className="icon-button" aria-label="Close preview" onClick={() => setPreview(null)} data-testid="button-close-preview"><X size={18}/></button></div>
      <iframe key={preview} src={fileUrl(brand, preview, true)} title={`Preview of ${preview}`}/>
    </section>}
  </div>;
}
