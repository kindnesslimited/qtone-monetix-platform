import { useEffect } from 'react';
import { Link } from 'wouter';
import { ArrowLeft, ArrowUpRight, Mail, ShieldCheck } from 'lucide-react';
import { brandName, brandText } from './lib/platform-brand';

const operator = 'KINDNESS LTD';
const operatorLocation = 'Rwanda';
const contactEmail = 'kindnesslimited@gmail.com';
const lastUpdated = 'October 26, 2026';

type LegalSection = {
  title: string;
  paragraphs?: string[];
  bullets?: string[];
};

function setPageMetadata(title: string, description: string) {
  const oldTitle = document.title;
  const metas = [
    { selector: 'meta[name="description"]', value: description },
    { selector: 'meta[property="og:title"]', value: title },
    { selector: 'meta[property="og:description"]', value: description },
    { selector: 'meta[name="twitter:title"]', value: title },
    { selector: 'meta[name="twitter:description"]', value: description },
  ].map(({ selector, value }) => {
    const element = document.querySelector<HTMLMetaElement>(selector);
    const oldValue = element?.content;
    if (element) element.content = value;
    return { element, oldValue };
  });
  document.title = title;
  return () => {
    document.title = oldTitle;
    metas.forEach(({ element, oldValue }) => {
      if (element && oldValue !== undefined) element.content = oldValue;
    });
  };
}

function PolicySection({ section, index }: { section: LegalSection; index: number }) {
  return <section className="legal-section" aria-labelledby={`legal-section-${index}`}>
    <h2 id={`legal-section-${index}`}>{brandText(section.title)}</h2>
    {section.paragraphs?.map((paragraph, i) => <p key={i}>{brandText(paragraph)}</p>)}
    {section.bullets && <ul>{section.bullets.map((bullet, i) => <li key={i}>{brandText(bullet)}</li>)}</ul>}
  </section>;
}

function PolicyPage({
  title,
  subtitle,
  sections,
  contactAction,
}: {
  title: string;
  subtitle: string;
  sections: LegalSection[];
  contactAction?: { label: string; href: string };
}) {
  useEffect(() => setPageMetadata(`${brandText(title)} | ${brandName}`, brandText(subtitle)), [title, subtitle]);

  return <article className="legal-page page-enter">
    <div className="legal-topline">
      <Link href="/" className="legal-back"><ArrowLeft size={15}/> Back to {brandName}</Link>
      <span><ShieldCheck size={14}/> {brandName} LEGAL</span>
    </div>
    <header className="legal-heading">
      <div className="eyebrow">KINDNESS LTD · RWANDA</div>
      <h1>{brandText(title)}</h1>
      <p>{brandText(subtitle)}</p>
      <small>Last updated {lastUpdated}</small>
    </header>
    <aside className="legal-disclaimer" role="note">
      This is general information, not legal advice. Please have a qualified lawyer review it for the laws that apply to {brandName} and its users.
    </aside>
    <div className="legal-content">
      {sections.map((section, index) => <PolicySection key={section.title} section={section} index={index}/>)}
    </div>
    {contactAction && <a className="button button-gold legal-request-button" href={brandText(contactAction.href)}>
      <Mail size={16}/>{brandText(contactAction.label)}<ArrowUpRight size={15}/>
    </a>}
    <nav className="legal-related" aria-label="Related legal pages">
      <Link href="/terms">Terms of Service <ArrowUpRight size={15}/></Link>
      <Link href="/privacy">Privacy Policy <ArrowUpRight size={15}/></Link>
      <Link href="/data-deletion">Data deletion instructions <ArrowUpRight size={15}/></Link>
      <a href={`mailto:${contactEmail}`}><Mail size={15}/> Contact {brandName} about this document</a>
    </nav>
  </article>;
}

const termsSections: LegalSection[] = [
  {
    title: '1. About QTONE and these terms',
    paragraphs: [
      'QTONE is a content and creator platform operated by KINDNESS LTD in Rwanda (“QTONE,” “we,” “us,” or “our”). These Terms apply when you visit QTONE, create an account, publish or view content, use events or messaging, or use a payment or utility feature.',
      'By accessing or using QTONE, you agree to these Terms and the Privacy Policy. If you do not agree, do not use the service.',
    ],
  },
  {
    title: '2. Who may use QTONE',
    paragraphs: [
      'You must be at least 15 years old to create or use a QTONE account. If you are 15–17, involve a parent or legal guardian where required by the laws that apply to you. Do not create an account if you are below the applicable minimum age.',
      'Give accurate account and profile information, keep access to your email secure, and tell us if you believe someone else is using your account.',
    ],
  },
  {
    title: '3. The service',
    paragraphs: [
      'QTONE provides creator and member profiles, public feeds for stories and media, supported public-content imports or embeds, follows and other interactions, messaging, events, and—in supported markets—mobile-money utility purchases. Features and availability can differ by country and may change.',
      'Third-party videos and posts may play through the original provider’s approved player. QTONE does not control those providers or promise that every external post can be imported, embedded, or kept available.',
    ],
  },
  {
    title: '4. Your content and permissions',
    paragraphs: [
      'You keep ownership of content you create. You give QTONE a limited, non-exclusive, worldwide permission to host, store, reproduce, format, display, and distribute the content you submit as needed to operate and secure the QTONE service. This permission ends for content when it is removed from QTONE, except where copies must remain for a limited time in backups, safety records, or legal records.',
      'Only upload or link material you own or are authorized to share. You are responsible for permissions, music and image rights, privacy consent, and any other rights needed for your content. Public profile details and published posts may be viewed, shared, or embedded by other people.',
    ],
  },
  {
    title: '5. Acceptable use and moderation',
    paragraphs: [
      'Do not use QTONE to break the law, threaten or harass people, exploit or endanger minors, publish content without necessary rights or consent, impersonate another person, commit fraud, evade payment or access controls, scrape the service at scale, interfere with security, or distribute malware.',
      'QTONE may review reports and take proportionate action—including removing or limiting content, issuing a warning, suspending an account, or permanently blocking it—when needed for safety, legal compliance, or these Terms. We may record moderation reasons and actions for accountability. You may contact us to ask about an action.',
    ],
  },
  {
    title: '6. Payments, utilities, and access',
    paragraphs: [
      'Where checkout is available, review the displayed service, total price, currency, provider, and access period before confirming. A payment request is not proof that a service was delivered. QTONE access tied to a utility purchase is granted only when the payment and the required service delivery are confirmed by the applicable providers.',
      'Payments may be processed by BeSoft and utility services may be fulfilled by eFashe in supported markets. Their service availability and terms may also apply. Access passes do not renew automatically unless a checkout page expressly says otherwise. Refunds, failed delivery, and disputes are handled under applicable law and the terms of the relevant provider; contact QTONE with the order reference for help.',
    ],
  },
  {
    title: '7. Creator views and rewards',
    paragraphs: [
      'QTONE may record views, playback, and other activity to measure service use, detect abuse, and prepare creator reports. A profile visit, external-platform view, or automated playback is not necessarily a qualified QTONE view.',
      'If a creator reward program is active for a market or period, earnings are determined by the applicable published rules, eligible revenue, qualified views, verification, and reconciliation. A view or displayed estimate does not by itself guarantee a payment. Rates, eligibility, and payment availability may change as permitted by law; QTONE will not describe an estimate as a settled payout.',
    ],
  },
  {
    title: '8. Events and external services',
    paragraphs: [
      'Event listings may include links to an organizer or ticket seller. Unless a QTONE checkout specifically states otherwise, the external organizer—not QTONE—sets ticket availability, pricing, and fulfilment. External sites, platforms, and embedded media have their own terms and privacy practices.',
    ],
  },
  {
    title: '9. QTONE property and service availability',
    paragraphs: [
      'QTONE’s name, logo, software, and platform design are owned by or licensed to KINDNESS LTD. These Terms do not give you ownership of them. We work to keep the service available but do not guarantee uninterrupted or error-free operation. We may change, pause, or discontinue a feature.',
    ],
  },
  {
    title: '10. Suspension, termination, and changes',
    paragraphs: [
      'You may stop using QTONE at any time. Contact us to request account closure or help with your information. We may restrict or end access for serious or repeated violations, security risks, legal requirements, or service closure. Some records may be retained where necessary for safety, payment reconciliation, or legal obligations.',
      'We may update these Terms. We will change the “Last updated” date when we do. Material changes will be communicated through QTONE or another reasonable notice method where required. Continued use after a change takes effect means you accept the updated Terms.',
    ],
  },
  {
    title: '11. Disclaimers and liability',
    paragraphs: [
      'To the extent permitted by law, QTONE is provided “as available.” We do not guarantee external content, third-party services, uninterrupted access, or a particular creator income. Nothing in these Terms excludes a right or liability that cannot lawfully be excluded or limited.',
      'To the extent permitted by applicable law, KINDNESS LTD is not responsible for indirect or consequential loss arising from use of QTONE. These Terms do not limit consumer rights that apply to you under mandatory law.',
    ],
  },
  {
    title: '12. Governing law and contact',
    paragraphs: [
      'These Terms are governed by the laws of Rwanda, subject to any mandatory consumer protections or other rules that apply in your country. Courts with jurisdiction under those laws may hear disputes.',
      `For questions or complaints about these Terms, contact KINDNESS LTD at ${contactEmail}.`,
    ],
  },
];

const privacySections: LegalSection[] = [
  {
    title: '1. Who is responsible for your information',
    paragraphs: [
      `QTONE is operated by ${operator} in ${operatorLocation}. For privacy questions, access requests, corrections, or deletion requests, email ${contactEmail}.`,
      'This policy explains information used when you browse QTONE, create or use an account, publish or view content, use messaging or events, connect supported social channels, or make a supported utility purchase.',
    ],
  },
  {
    title: '2. Information we process',
    bullets: [
      'Account and sign-in details, including your email address, one-time-code challenge records, account role, and secure session/device identifiers.',
      'Profile information you choose to provide, such as display name, handle, biography, country, profile image, and public social-channel links.',
      'Content and interactions, including posts, media, comments, messages, follows, saves, event participation, reports, and moderation records.',
      'Usage and technical information, such as pages and content viewed, playback activity, view-qualification events, browser/device information, and security or error logs.',
      'When you use a supported utility checkout: the phone number you enter, requested service, amount and currency, order and provider references, and payment or delivery status. Payment providers may process payment credentials through their own systems.',
      'If you choose to connect a supported social account, the authorization data and channel or post information needed for the feature you requested. We do not ask you to provide your social-network password to QTONE.',
    ],
  },
  {
    title: '3. How we use information',
    bullets: [
      'To create and secure accounts, send sign-in codes, and support account switching on a verified browser.',
      'To display profiles and content, operate feeds and messaging, import supported public content, and respond to support requests.',
      'To measure QTONE views and playback, prepare creator reports, calculate eligible rewards under active rules, and detect manipulation or fraud.',
      'To initiate and reconcile supported payments, deliver requested services, handle failed orders, and meet financial or legal recordkeeping duties.',
      'To moderate content, protect users and the service, diagnose errors, and comply with lawful requests.',
    ],
  },
  {
    title: '4. When information is shared',
    paragraphs: [
      'Public profile details and published content are visible to QTONE visitors and may be copied or shared by them. Drafts and private account details are not intentionally presented as public content.',
      'We share the information needed with service providers that operate QTONE: hosting, database, and file-storage providers; email and authentication providers; BeSoft for supported payment processing; eFashe for supported utility fulfilment; and social or video platforms when you request an import, connection, or embedded player. These providers process information under their own terms and privacy notices.',
      'We may also disclose information when required by law, to respond to a valid legal request, to protect people or the service, or as part of a business transfer with appropriate safeguards.',
    ],
  },
  {
    title: '5. Cookies and browser storage',
    paragraphs: [
      'QTONE uses necessary session cookies to keep you signed in and an opaque, HttpOnly device identifier to support switching between email-verified accounts on the same browser. The site also stores your display preference and a session preview timer in browser storage. These are used for service functionality and are not a promise that QTONE uses advertising cookies.',
      'You can control cookies and local storage through your browser. Blocking necessary storage may prevent sign-in or other features from working.',
    ],
  },
  {
    title: '6. Retention and security',
    paragraphs: [
      'We keep information while needed to provide QTONE, secure accounts, honor transactions, prepare reports, address disputes, and meet legal obligations. Retention periods differ by record type. You can ask us to delete or correct information; we may retain limited records where the law or a legitimate security or payment obligation requires it.',
      'We use access controls and technical safeguards designed to protect information. No internet transmission or storage system can be guaranteed completely secure.',
    ],
  },
  {
    title: '7. Your choices and requests',
    paragraphs: [
      `You can edit profile information and manage content through QTONE where those controls are available. You may disconnect supported social channels, stop using the service, or email ${contactEmail} to request access, correction, or deletion of personal information. We may ask you to verify your identity before responding and will handle requests under the laws that apply.`,
    ],
  },
  {
    title: '8. Age and children',
    paragraphs: [
      'QTONE accounts are for people aged 15 or older. We do not knowingly invite children under 15 to create accounts. If you believe a child under 15 has provided personal information, contact us so we can review and take appropriate steps.',
    ],
  },
  {
    title: '9. International processing and external platforms',
    paragraphs: [
      'QTONE is operated in Rwanda, but infrastructure providers and social, video, email, and payment services may process information in other countries. When you follow a link or play an embedded item from another platform, that provider may receive technical information directly from your browser under its own privacy policy.',
    ],
  },
  {
    title: '10. Changes and contact',
    paragraphs: [
      'We may update this Privacy Policy as QTONE changes. We will update the date above and use QTONE or another reasonable method to communicate material changes where required.',
      `For privacy requests or questions, contact KINDNESS LTD at ${contactEmail}.`,
    ],
  },
];

const dataDeletionSections: LegalSection[] = [
  {
    title: '1. Request deletion',
    paragraphs: [
      `Email ${contactEmail} from the address registered to your QTONE account. Use the subject “QTONE account and data deletion request.” You may request closure of your whole QTONE account, deletion of Instagram-connected data only, or both.`,
      'If you cannot access your registered email, contact us from another address and tell us the QTONE account email or handle so we can explain a safe way to verify the request.',
    ],
  },
  {
    title: '2. What to include',
    bullets: [
      'The email address or QTONE handle linked to your account.',
      'Your Instagram username, if you want Instagram-connected information removed.',
      'Whether you want the whole QTONE account closed or only particular data deleted.',
    ],
    paragraphs: [
      'Do not send your password, one-time sign-in code, payment PIN, or social-media password. We may ask for reasonable information to verify that you control the account before acting.',
    ],
  },
  {
    title: '3. Data we will delete or de-identify',
    paragraphs: [
      'After verifying your request, QTONE will delete or de-identify the personal information associated with the requested account from active systems where it can be separated and removed. For a full account deletion, this includes your QTONE account and profile details, profile image, QTONE-uploaded content, imported Instagram content and account details held by QTONE, saved social connection tokens, and account-linked follows, saves, comments, and other interactions, subject to the exceptions below.',
      'Closing an account ends access to that account and may not be reversible. Copies of content already shared, downloaded, or retained by other users may remain outside QTONE’s control.',
    ],
  },
  {
    title: '4. Information we may need to retain',
    paragraphs: [
      'We may keep the minimum information needed where required or permitted by law, or where reasonably necessary to complete payment and payout records, resolve a dispute or chargeback, prevent fraud, protect users and platform security, enforce our terms, or establish or defend a legal claim. Retained records are restricted to those purposes and kept only as long as needed for them.',
      'Deleted data may remain temporarily in protected backups until those backups are rotated or overwritten through the normal backup process.',
    ],
  },
  {
    title: '5. Instagram and other third-party services',
    paragraphs: [
      'A deletion request to QTONE applies to information QTONE holds; it does not delete information held by Instagram, Meta, or another service. To remove data from those services, use their own privacy and account controls. Removing QTONE’s access in Instagram settings can stop future access, but please also email QTONE to request deletion of data already held here.',
      'QTONE cannot remove copies of your posts that remain on Instagram or content that another person independently copied or shared.',
    ],
  },
  {
    title: '6. Verification and response',
    paragraphs: [
      'We will confirm receipt, verify the request when reasonably needed, and process it without undue delay and within the time required by applicable law. If we cannot verify the request or must retain particular records, we will explain what we can and cannot delete and why.',
      `For help with a request, contact ${operator} at ${contactEmail}.`,
    ],
  },
];

export function TermsPage() {
  return <PolicyPage
    title="Terms of Service"
    subtitle="The rules for using QTONE, publishing work, and taking part in our creator community."
    sections={termsSections}
  />;
}

export function PrivacyPage() {
  return <PolicyPage
    title="Privacy Policy"
    subtitle="How QTONE uses and protects account, content, viewing, and transaction information."
    sections={privacySections}
  />;
}

export function DataDeletionPage() {
  // Brand the plain text before encoding; encoded whitespace masks word boundaries.
  const subject = encodeURIComponent(brandText('QTONE account and data deletion request'));
  const body = encodeURIComponent(
    brandText('QTONE account email or handle:\nInstagram username (if relevant):\nRequest: delete my QTONE account and associated data / delete Instagram-connected data only\n')
  );
  return <PolicyPage
    title="User Data Deletion Instructions"
    subtitle="How to ask QTONE to close your account and delete personal data, including information connected to Instagram."
    sections={dataDeletionSections}
    contactAction={{
      label: 'Email a deletion request',
      href: `mailto:${contactEmail}?subject=${subject}&body=${body}`,
    }}
  />;
}
