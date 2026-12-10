// Customer-facing copy for the Monetise (BePay Pochi) WhatsApp and USSD utility sales flow.
// Rwanda numbers default to Kinyarwanda; every other number defaults to English.
// Customers can switch at any step to Kinyarwanda, English, Kiswahili or French.

export type ChannelLocale = "rw" | "en" | "sw" | "fr";
export const CHANNEL_LOCALES: readonly ChannelLocale[] = ["rw", "en", "sw", "fr"];

export function defaultChannelLocale(phone: string | null | undefined): ChannelLocale {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.startsWith("250") ? "rw" : "en";
}

const LANGUAGE_COMMANDS: Record<string, ChannelLocale> = {
  rw: "rw", kinyarwanda: "rw", ikinyarwanda: "rw",
  en: "en", eng: "en", english: "en", icyongereza: "en",
  sw: "sw", swa: "sw", swahili: "sw", kiswahili: "sw",
  fr: "fr", french: "fr", francais: "fr", "français": "fr", igifaransa: "fr",
};

export function languageCommand(command: string): ChannelLocale | null {
  return LANGUAGE_COMMANDS[command.trim().toLowerCase()] ?? null;
}

export function isLanguageMenuCommand(command: string): boolean {
  return ["lang", "language", "languages", "ururimi", "lugha", "langue"].includes(command.trim().toLowerCase());
}

export const YES_WORDS = ["yes", "y", "1", "pay", "confirm", "ok", "yego", "ndiyo", "oui", "ego"];
export const NO_WORDS = ["cancel", "no", "oya", "hapana", "non", "annuler", "hagarika", "ghairi"];
export const SUPPORT_WORDS = ["support", "agent", "human", "ubufasha", "msaada", "aide"];

type Vars = Record<string, string | number>;
type Entry = Record<ChannelLocale, string>;

const M = {
  rraBreakdown: {
    rw: "\nRRA: {service} RWF + ikiguzi cya serivisi {charge} RWF.\nIgihembo cyawe: {cashback} RWF; BESOFT: {besoft} RWF; Admin: {admin} RWF; asigaye: {collection} RWF.",
    en: "\nRRA: {service} RWF + {charge} RWF service charge.\nYour reward: {cashback} RWF; BESOFT: {besoft} RWF; Admin: {admin} RWF; collection remainder: {collection} RWF.",
    sw: "\nRRA: {service} RWF + ada {charge} RWF.\nZawadi yako: {cashback} RWF; BESOFT: {besoft} RWF; Admin: {admin} RWF; salio la ukusanyaji: {collection} RWF.",
    fr: "\nRRA : {service} RWF + {charge} RWF de frais.\nVotre récompense : {cashback} RWF ; BESOFT : {besoft} RWF ; Admin : {admin} RWF ; solde collecté : {collection} RWF.",
  },
  detailsReview: {
    rw: "Reba amakuru yatanzwe n'utanga serivisi:\nIzina: {name}\nSerivisi: {service}\nIgicuruzwa: {product}\nUtanga serivisi: {provider}\nKonti: {account}\nAndika OK niba ari byo. Nta kwishyura kuratangira.",
    en: "Review the supplier details:\nName: {name}\nService: {service}\nProduct: {product}\nProvider: {provider}\nAccount: {account}\nReply OK if correct. No payment has started.",
    sw: "Kagua taarifa za mtoa huduma:\nJina: {name}\nHuduma: {service}\nBidhaa: {product}\nMtoa huduma: {provider}\nAkaunti: {account}\nJibu OK ikiwa ni sahihi. Malipo hayajaanza.",
    fr: "Vérifiez les informations du fournisseur :\nNom : {name}\nService : {service}\nProduit : {product}\nFournisseur : {provider}\nCompte : {account}\nRépondez OK si tout est correct. Aucun paiement commencé.",
  },
  supplierNameMissing: {
    rw: "Izina ntiryatanzwe n'utanga serivisi", en: "Not supplied by the provider",
    sw: "Jina halikutolewa na mtoa huduma", fr: "Non communiqué par le fournisseur",
  },
  recipientNameUnavailable: {
    rw: "Izina ntiryatanzwe; genzura nimero cyangwa kode.",
    en: "Name not returned; check the number or code.",
    sw: "Jina halikutolewa; hakiki namba au msimbo.",
    fr: "Nom non communiqué ; vérifiez le numéro ou le code.",
  },
  payerNameUnavailable: {
    rw: "Izina rya nimero yo gucibwa ntiryabonetse; genzura nimero.",
    en: "Debit number name not returned; check the number.",
    sw: "Jina la namba ya malipo halikupatikana; hakiki namba.",
    fr: "Nom du numéro débité introuvable ; vérifiez le numéro.",
  },
  payerNameChecked: {
    rw: "Izina rya MTN ryemejwe", en: "MTN name checked",
    sw: "Jina la MTN limehakikiwa", fr: "Nom MTN vérifié",
  },
  nameFromProvider: {
    rw: "Izina ryatanzwe n'utanga serivisi", en: "name returned by the service provider",
    sw: "jina limetolewa na mtoa huduma", fr: "nom communiqué par le fournisseur",
  },
  networkNameVerified: {
    rw: "Izina ryemejwe na {network}", en: "{network} name verified",
    sw: "Jina limethibitishwa na {network}", fr: "Nom vérifié par {network}",
  },
  rewardChoice: {
    rw: "Hitamo {amount} RWF:\n1. Isubire kuri nimero yishyuye\n2. Savings in Ejoheza",
    en: "Choose {amount} RWF:\n1. Return to paying number\n2. Savings in Ejoheza",
    sw: "Chagua {amount} RWF:\n1. Rudisha kwa nambari iliyolipa\n2. Savings in Ejoheza",
    fr: "Choisissez {amount} RWF :\n1. Renvoyer au numéro payeur\n2. Savings in Ejoheza",
  },
  rewardDestinationChoice: {
    rw: "Hitamo cashback {amount} RWF:\n1. Yisubize kuri nimero yishyuye\n2. Yizigame muri Ejoheza",
    en: "Choose your {amount} RWF cashback:\n1. Return it to the debit number\n2. Save it in Ejoheza",
    sw: "Chagua cashback ya {amount} RWF:\n1. Irudishe kwa namba iliyolipa\n2. Ihifadhi Ejoheza",
    fr: "Choisissez votre cashback de {amount} RWF :\n1. Le renvoyer au numéro débité\n2. L'épargner dans Ejoheza",
  },
  rewardAuthorizesPayment: {
    rw: "Hitamo 1 cyangwa 2 wohereze icyifuzo cyo kwishyura. Andika *NO* uhagarike.",
    en: "Reply 1 or 2 to request payment now. Reply *NO* to cancel.",
    sw: "Jibu 1 au 2 kutuma ombi la malipo sasa. Jibu *NO* kughairi.",
    fr: "Répondez 1 ou 2 pour demander le paiement. *NO* pour annuler.",
  },
  ussdRewardReview: {
    rw: "{service}\nUwakira: {account}\n{method}\nIbyishyurwa: {payer}\nIgiteranyo: {total} RWF · Igihembo: {reward} RWF\n1. Cashback kuri nimero yishyuye\n2. Savings in Ejoheza\nHitamo 1/2 wishyure. NO: hagarika.",
    en: "{service}\nRecipient: {account}\n{method}\nDebit: {payer}\nTotal: {total} RWF · Reward: {reward} RWF\n1. Return cashback to debit number\n2. Save in Ejoheza\nChoose 1/2 to pay. NO: cancel.",
    sw: "{service}\nMpokeaji: {account}\n{method}\nItakayotozwa: {payer}\nJumla: {total} RWF · Zawadi: {reward} RWF\n1. Rudisha cashback kwa namba iliyolipa\n2. Hifadhi Ejoheza\nChagua 1/2 kulipa. NO: ghairi.",
    fr: "{service}\nBénéficiaire : {account}\n{method}\nDébit : {payer}\nTotal : {total} RWF · Récompense : {reward} RWF\n1. Renvoyer au numéro débité\n2. Épargner dans Ejoheza\nChoisissez 1/2 pour payer. NO : annuler.",
  },
  paymentRewardReview: {
    rw: "{service}\nUwakira: {account}\n{method}\nGucibwa: {payer}\nIgiteranyo: {total} RWF.{extra}",
    en: "{service}\nRecipient: {account}\n{method}\nDebit: {payer}\nTotal: {total} RWF.{extra}",
    sw: "{service}\nMpokeaji: {account}\n{method}\nItakayotozwa: {payer}\nJumla: {total} RWF.{extra}",
    fr: "{service}\nBénéficiaire : {account}\n{method}\nDébit : {payer}\nTotal : {total} RWF.{extra}",
  },
  savingsChosen: {
    rw: "\nSavings in Ejoheza: {amount} RWF.",
    en: "\nSavings in Ejoheza: {amount} RWF.",
    sw: "\nSavings in Ejoheza: {amount} RWF.",
    fr: "\nSavings in Ejoheza : {amount} RWF.",
  },
  savingsPaid: {
    rw: "\nSavings in Ejoheza: {amount} RWF. Ref {id}.",
    en: "\nSavings in Ejoheza: {amount} RWF. Ref {id}.",
    sw: "\nSavings in Ejoheza: {amount} RWF. Ref {id}.",
    fr: "\nSavings in Ejoheza : {amount} RWF. Réf. {id}.",
  },
  savingsProviderConfirmed: {
    rw: "\nAPI yemeje kohereza {amount} RWF kuri nimero yo kwizigamira; ntibyemejwe ukwabyo ko yageze kuri konti ya Ejoheza. Ref {id}.",
    en: "\nThe provider confirms {amount} RWF was sent to the savings number; this does not independently verify an official Ejoheza account credit. Provider ref {id}.",
    sw: "\nMtoa huduma amethibitisha kutuma {amount} RWF kwa nambari ya akiba; hii haithibitishi salio rasmi la Ejoheza. Kumb. ya mtoa huduma {id}.",
    fr: "\nLe fournisseur confirme l'envoi de {amount} RWF au numéro d'épargne ; cela ne vérifie pas un crédit officiel Ejoheza. Réf. fournisseur {id}.",
  },
  savingsSending: {
    rw: "\nSavings in Ejoheza: {amount} RWF irimo koherezwa.",
    en: "\nSavings in Ejoheza: {amount} RWF sending.",
    sw: "\nSavings in Ejoheza: {amount} RWF inatumwa.",
    fr: "\nSavings in Ejoheza : {amount} RWF en cours.",
  },
  cashbackReview: {
    rw: "\nAmafaranga asubizwa arimo kugenzurwa. Ntukongere kwishyura.",
    en: "\nYour cashback is being checked. Do not pay again.",
    sw: "\nCashback yako inakaguliwa. Usilipe tena.",
    fr: "\nVotre cashback est en cours de vérification. Ne payez pas à nouveau.",
  },
  savingsReview: {
    rw: "\nAmafaranga yo kwizigamira arimo kugenzurwa. Ntukongere kwishyura.",
    en: "\nYour savings collection is being checked. Do not pay again.",
    sw: "\nUkusanyaji wa akiba yako unakaguliwa. Usilipe tena.",
    fr: "\nVotre collecte d'épargne est en cours de vérification. Ne payez pas à nouveau.",
  },
  savingsReport: {
    rw: "SAVINGS IN EJOHEZA\nYegeranyijwe: {collected} RWF\nItegereje: {pending} RWF\nIbikorwa: {count}\n{rows}",
    en: "SAVINGS IN EJOHEZA\nCollected: {collected} RWF\nPending: {pending} RWF\nTransactions: {count}\n{rows}",
    sw: "SAVINGS IN EJOHEZA\nZilizokusanywa: {collected} RWF\nZinazosubiri: {pending} RWF\nMiamala: {count}\n{rows}",
    fr: "SAVINGS IN EJOHEZA\nCollecté : {collected} RWF\nEn attente : {pending} RWF\nTransactions : {count}\n{rows}",
  },
  savingsReportHint: {
    rw: "Andika EJOHEZA urebe raporo yawe yo kwizigamira",
    en: "Reply EJOHEZA for your savings collection report",
    sw: "Jibu EJOHEZA kwa ripoti yako ya ukusanyaji wa akiba",
    fr: "Répondez EJOHEZA pour votre rapport de collecte",
  },
  welcome: {
    rw: "Murakaza neza kuri BePay Pochi app.",
    en: "Welcome to BePay Pochi app.",
    sw: "Karibu kwenye BePay Pochi app.",
    fr: "Bienvenue sur l'application BePay Pochi.",
  },
  invalidPhone: {
    rw: "Andika nimero ya Rwanda itangizwa na 07.",
    en: "Enter a valid Rwanda phone number.",
    sw: "Weka nambari halali ya Rwanda.",
    fr: "Saisissez un numéro valide du Rwanda.",
  },
  invalidRequest: {
    rw: "Icyifuzo si cyo.",
    en: "Invalid request.",
    sw: "Ombi si sahihi.",
    fr: "Demande invalide.",
  },
  serviceUnavailable: {
    rw: "Serivisi ntiyabonetse. Ongera ugerageze.",
    en: "Service unavailable. Try again.",
    sw: "Huduma haipatikani. Jaribu tena.",
    fr: "Service indisponible. Réessayez.",
  },
  welcomeSavings: {
    rw: "Kwizigamira muri EjoHeza ni amahitamo meza kurusha ayandi.\nGura serivisi z'ibanze maze wizigamire amafaranga usubizwa.",
    en: "Savings with Ejoheza the best choice\nBuy UTILITIES and save cashback",
    sw: "Kuweka akiba na Ejoheza ni chaguo bora\nNunua huduma na uweke akiba ya pesa unazorudishiwa",
    fr: "Épargner avec Ejoheza, le meilleur choix\nAchetez des services et épargnez votre cashback",
  },
  title: { rw: "SERIVISI ZA MONETISE", en: "MONETISE UTILITIES", sw: "HUDUMA ZA MONETISE", fr: "SERVICES MONETISE" },
  noServices: {
    rw: "Nta serivisi iboneka ubu.",
    en: "No services are available right now.",
    sw: "Hakuna huduma zinazopatikana sasa.",
    fr: "Aucun service n'est disponible pour le moment.",
  },
  navBack: {
    rw: "Andika BACK ubone izabanje", en: "Reply BACK for previous services",
    sw: "Jibu BACK kwa huduma zilizotangulia", fr: "Répondez BACK pour les services précédents",
  },
  navNext: {
    rw: "Andika NEXT ubone izindi serivisi", en: "Reply NEXT for more services",
    sw: "Jibu NEXT kwa huduma zaidi", fr: "Répondez NEXT pour plus de services",
  },
  help: { rw: "0. Ubufasha", en: "0. Help", sw: "0. Msaada", fr: "0. Aide" },
  languageHint: {
    rw: "Ururimi: RW, EN, SW, FR", en: "Language: RW, EN, SW, FR",
    sw: "Lugha: RW, EN, SW, FR", fr: "Langue : RW, EN, SW, FR",
  },
  languageMenu: {
    rw: "Hitamo ururimi:\nRW - Ikinyarwanda\nEN - English\nSW - Kiswahili\nFR - Français",
    en: "Choose a language:\nRW - Ikinyarwanda\nEN - English\nSW - Kiswahili\nFR - Français",
    sw: "Chagua lugha:\nRW - Ikinyarwanda\nEN - English\nSW - Kiswahili\nFR - Français",
    fr: "Choisissez une langue :\nRW - Ikinyarwanda\nEN - English\nSW - Kiswahili\nFR - Français",
  },
  languageSet: {
    rw: "Ururimi: Ikinyarwanda.", en: "Language: English.", sw: "Lugha: Kiswahili.", fr: "Langue : français.",
  },
  promptAirtime: {
    rw: "Andika nimero ya telefoni yohererezwa (2507...).",
    en: "Enter the recipient phone number (2507...).",
    sw: "Weka namba ya simu ya mpokeaji (2507...).",
    fr: "Saisissez le numéro de téléphone du bénéficiaire (2507...).",
  },
  promptElectricity: {
    rw: "Andika nimero ya kashe (cash power).",
    en: "Enter the electricity meter number.",
    sw: "Weka namba ya mita ya umeme.",
    fr: "Saisissez le numéro du compteur d'électricité.",
  },
  promptTv: {
    rw: "Andika nimero ya dekoderi cyangwa smartcard.",
    en: "Enter the TV decoder or smartcard number.",
    sw: "Weka namba ya dekoda au smartcard ya TV.",
    fr: "Saisissez le numéro du décodeur ou de la smartcard TV.",
  },
  promptRra: {
    rw: "Andika kode yo kwishyura RRA.",
    en: "Enter the RRA payment code.",
    sw: "Weka msimbo wa malipo wa RRA.",
    fr: "Saisissez le code de paiement RRA.",
  },
  promptAccount: {
    rw: "Andika nimero ya konti ya serivisi.",
    en: "Enter the service account number.",
    sw: "Weka namba ya akaunti ya huduma.",
    fr: "Saisissez le numéro de compte du service.",
  },
  payerPhone: {
    rw: "Nimero yo gucibwa amafaranga\nAndika nimero ya MTN Mobile Money yo mu Rwanda (urugero: 2507…).",
    en: "Number to debit\nEnter the Rwanda MTN Mobile Money number to charge (example: 2507…).",
    sw: "Namba itakayotozwa\nWeka namba ya MTN Mobile Money ya Rwanda (mfano: 2507…).",
    fr: "Numéro à débiter\nSaisissez le numéro MTN Mobile Money du Rwanda (exemple : 2507…).",
  },
  chooseOption: { rw: "Hitamo", en: "Choose an option", sw: "Chagua", fr: "Choisissez une option" },
  enterAmount: { rw: "Andika amafaranga", en: "Enter amount", sw: "Weka kiasi", fr: "Saisissez le montant" },
  amountListIntro: {
    rw: "Hitamo amafaranga yo kwishyura ukoresheje nimero:",
    en: "Choose an amount to pay by replying with its number:",
    sw: "Chagua kiasi cha kulipa kwa kujibu namba yake:",
    fr: "Choisissez le montant à payer en répondant avec son numéro :",
  },
  amountEntryTitle: {
    rw: "Amafaranga yo kwishyura:", en: "Amount to pay:",
    sw: "Kiasi cha kulipa:", fr: "Montant à payer :",
  },
  amountRange: { rw: "Amafaranga: {min}–{max} RWF", en: "Amount: {min}–{max} RWF", sw: "Kiasi: {min}–{max} RWF", fr: "Montant : {min}–{max} RWF" },
  cancelOption: { rw: "0. Hagarika", en: "0. Cancel", sw: "0. Ghairi", fr: "0. Annuler" },
  choosePayment: {
    rw: "Hitamo uburyo bwo kwishyura {amount} RWF:\n{methods}\nAndika 0 uhagarike.",
    en: "Choose payment for {amount} RWF:\n{methods}\nReply 0 to cancel.",
    sw: "Chagua malipo ya {amount} RWF:\n{methods}\nJibu 0 kughairi.",
    fr: "Choisissez le paiement de {amount} RWF :\n{methods}\nRépondez 0 pour annuler.",
  },
  mopayOption: {
    rw: "M Mobile Money (MoPay)", en: "M Mobile Money (MoPay)",
    sw: "M Mobile Money (MoPay)", fr: "M Mobile Money (MoPay)",
  },
  besoftOption: {
    rw: "B Mobile Money (BeSoft)", en: "B Mobile Money (BeSoft)",
    sw: "B Mobile Money (BeSoft)", fr: "B Mobile Money (BeSoft)",
  },
  cardOption: {
    rw: "Ikarita ya banki (nta yasubizwa)", en: "Bank card (secure checkout, no cashback)",
    sw: "Kadi ya benki (bila cashback)", fr: "Carte bancaire (paiement sécurisé, sans cashback)",
  },
  paymentOptionsUnavailable: {
    rw: "Uburyo bwo kwishyura ntibuboneka ubu. Nta bwishyu bwasabwe. Ongera ugerageze nyuma cyangwa wandike MENU.",
    en: "Payment options are temporarily unavailable. No payment was requested. Try again later or reply MENU.",
    sw: "Chaguo za malipo hazipatikani kwa muda. Hakuna malipo yaliyoombwa. Jaribu baadaye au jibu MENU.",
    fr: "Les options de paiement sont temporairement indisponibles. Aucun paiement demandé. Réessayez plus tard ou répondez MENU.",
  },
  cardMinimum: {
    rw: "\nIkarita ya banki itangirira ku 1,000 RWF.", en: "\nCard checkout starts at 1,000 RWF.",
    sw: "\nMalipo ya kadi yanaanzia 1,000 RWF.", fr: "\nLe paiement par carte commence à 1 000 RWF.",
  },
  confirm: {
    rw: "Emeza {service}{account}{payer}: {total} RWF.{extra}\nAndika YEGO {action}, cyangwa OYA uhagarike.",
    en: "Confirm {service}{account}{payer}: {total} RWF.{extra}\nReply YES to {action}, or NO to cancel.",
    sw: "Thibitisha {service}{account}{payer}: {total} RWF.{extra}\nJibu NDIYO {action}, au HAPANA kughairi.",
    fr: "Confirmez {service}{account}{payer} : {total} RWF.{extra}\nRépondez OUI pour {action}, ou NON pour annuler.",
  },
  paymentReview: {
    rw: "Reba neza mbere yo kwishyura:\nSerivisi: {service}\nKonti/nimero y'uwakira: {account}\nUburyo bwo kwishyura: {method}\nNimero icibwa: {payer}\nAmafaranga ya serivisi: {amount} RWF\nIkiguzi cya serivisi: {charge} RWF\nIgiteranyo: {total} RWF.{extra}\nNiba amakuru yose ari yo, subiza *OK* usabe kwishyura. Subiza *NO* uhagarike.",
    en: "Review before payment:\nService: {service}\nRecipient/account: {account}\nPayment method: {method}\nDebit number: {payer}\nService amount: {amount} RWF\nService charge: {charge} RWF\nTotal amount: {total} RWF.{extra}\nIf all details are correct, reply *OK* to request payment. Reply *NO* to cancel.",
    sw: "Kagua kabla ya kulipa:\nHuduma: {service}\nAkaunti/namba ya mpokeaji: {account}\nNjia ya malipo: {method}\nNamba itakayotozwa: {payer}\nKiasi cha huduma: {amount} RWF\nAda ya huduma: {charge} RWF\nJumla: {total} RWF.{extra}\nIkiwa maelezo yote ni sahihi, jibu *OK* kuomba malipo. Jibu *NO* kughairi.",
    fr: "Vérifiez avant de payer :\nService : {service}\nCompte/numéro du bénéficiaire : {account}\nMode de paiement : {method}\nNuméro à débiter : {payer}\nMontant du service : {amount} RWF\nFrais de service : {charge} RWF\nTotal : {total} RWF.{extra}\nSi tout est correct, répondez *OK* pour demander le paiement. Répondez *NO* pour annuler.",
  },
  bankCardMethod: {
    rw: "Ikarita ya banki", en: "Bank card", sw: "Kadi ya benki", fr: "Carte bancaire",
  },
  payerNotRequiredCard: {
    rw: "Nta nimero isabwa kuri karita", en: "Not needed for card",
    sw: "Haihitajiki kwa kadi", fr: "Non requis pour la carte",
  },
  notProvided: {
    rw: "Ntabwo yatanzwe", en: "Not provided", sw: "Haijatolewa", fr: "Non fourni",
  },
  confirmTo: { rw: " kuri {account}", en: " to {account}", sw: " kwa {account}", fr: " vers {account}" },
  confirmFrom: {
    rw: " wishyura na {payer} ukoresheje {provider}",
    en: " from {payer} using {provider}",
    sw: " kutoka {payer} kwa {provider}",
    fr: " depuis {payer} avec {provider}",
  },
  confirmCashback: {
    rw: " Cashback {amount} RWF izajya kuri nimero yishyuye.",
    en: " Cashback of {amount} RWF will go to the paying number.",
    sw: " Cashback ya {amount} RWF itaenda kwa nambari iliyolipa.",
    fr: " Le cashback de {amount} RWF ira au numéro payeur.",
  },
  confirmNoCard: {
    rw: " Ikarita nta yasubizwa.", en: " No cashback on card.", sw: " Hakuna cashback kwa kadi.", fr: " Pas de cashback par carte.",
  },
  actionCard: {
    rw: "ufungure kwishyura n'ikarita", en: "open secure card checkout",
    sw: "kufungua malipo ya kadi", fr: "ouvrir le paiement par carte",
  },
  actionMomo: {
    rw: "usabe kwishyura na Mobile Money", en: "request Mobile Money",
    sw: "kuomba malipo ya Mobile Money", fr: "demander le paiement Mobile Money",
  },
  pending: {
    rw: "Nomero {reference}\n{prompt}\nNiba prompt itabonetse, reba Mobile Money transactions zitegereje. Ntukongere kwishyura mu gihe bugitegereje. PDF izoherezwa serivisi imaze kwemezwa.",
    en: "Reference {reference}\n{prompt}\nIf no prompt appears, check pending transactions in your Mobile Money app. Do not retry while pending. A PDF receipt follows confirmed delivery.",
    sw: "Kumbukumbu {reference}\n{prompt}\nIkiwa ombi halionekani, angalia miamala inayosubiri kwenye Mobile Money. Usijaribu tena. Risiti ya PDF itatumwa baada ya huduma kuthibitishwa.",
    fr: "Référence {reference}\n{prompt}\nSi aucune demande n'apparaît, vérifiez les transactions en attente dans Mobile Money. Ne réessayez pas. Le reçu PDF suivra la livraison confirmée.",
  },
  supportPrompt: {
    rw: "Andika ubutumwa bugufi ku bufasha bwa Monetise. Ntukohereze PIN cyangwa kode y'ibanga.",
    en: "Send a short message for Monetise support. Do not send your PIN or verification code.",
    sw: "Tuma ujumbe mfupi kwa msaada wa Monetise. Usitume PIN wala msimbo wa uthibitisho.",
    fr: "Envoyez un court message au support Monetise. N'envoyez jamais votre PIN ni votre code.",
  },
  unsupported: {
    rw: "Ntitwabashije gusoma ubwo butumwa. Subiza ukoresheje inyandiko.",
    en: "I could not read that message. Please reply with text.",
    sw: "Sikuweza kusoma ujumbe huo. Tafadhali jibu kwa maandishi.",
    fr: "Je n'ai pas pu lire ce message. Répondez par texte.",
  },
  replyText: { rw: "Subiza ukoresheje inyandiko.", en: "Reply with text.", sw: "Jibu kwa maandishi.", fr: "Répondez par texte." },
  statusNotFound: {
    rw: "Nta bwishyu buheruka bwabonetse. Andika MENU utangire.",
    en: "No recent utility payment was found. Reply MENU to start.",
    sw: "Hakuna malipo ya hivi karibuni. Jibu MENU kuanza.",
    fr: "Aucun paiement récent trouvé. Répondez MENU pour commencer.",
  },
  cancelled: {
    rw: "Byahagaritswe. Nta bwishyu bushya bwatangiye.",
    en: "Cancelled. No new payment was started.",
    sw: "Imeghairiwa. Hakuna malipo mapya yaliyoanzishwa.",
    fr: "Annulé. Aucun nouveau paiement n'a été lancé.",
  },
  supportSaved: {
    rw: "Ubusabe bw'ubufasha bwakiriwe. Nomero {reference}.",
    en: "Support request saved. Reference {reference}.",
    sw: "Ombi la msaada limehifadhiwa. Kumbukumbu {reference}.",
    fr: "Demande d'aide enregistrée. Référence {reference}.",
  },
  supportUnavailable: {
    rw: "Ubufasha ntibuboneka ubu. Ongera ugerageze.",
    en: "Support is temporarily unavailable. Please try again.",
    sw: "Msaada haupatikani kwa sasa. Jaribu tena.",
    fr: "Le support est temporairement indisponible. Réessayez.",
  },
  chooseService: { rw: "Hitamo nimero ya serivisi.", en: "Choose a service number.", sw: "Chagua namba ya huduma.", fr: "Choisissez le numéro d'un service." },
  invalidAccount: {
    rw: "Andika nimero ya konti nyayo.", en: "Enter a valid account reference.",
    sw: "Weka namba sahihi ya akaunti.", fr: "Saisissez une référence de compte valide.",
  },
  accountNotValidated: {
    rw: "Iyi konti ntiyemejwe. Yisuzume wongere ugerageze.",
    en: "This account could not be validated. Check it and try again.",
    sw: "Akaunti hii haikuthibitishwa. Ikague na ujaribu tena.",
    fr: "Ce compte n'a pas pu être validé. Vérifiez-le et réessayez.",
  },
  startAgain: { rw: "Ongera utangire wandika MENU.", en: "Start again from MENU.", sw: "Anza tena kwa MENU.", fr: "Recommencez avec MENU." },
  chooseListed: {
    rw: "Hitamo imwe mu zatanzwe.", en: "Choose one of the listed options.",
    sw: "Chagua moja ya chaguo zilizoorodheshwa.", fr: "Choisissez une des options listées.",
  },
  invalidAmount: {
    rw: "Andika amafaranga yemewe (RWF yuzuye).", en: "Enter an available whole-RWF amount.",
    sw: "Weka kiasi kinachopatikana kwa RWF kamili.", fr: "Saisissez un montant disponible en RWF entiers.",
  },
  cardBelowMinimum: {
    rw: "Ikarita ya banki itangirira ku 1,000 RWF. Andika 1 kuri Mobile Money cyangwa MENU utangire.",
    en: "Bank-card checkout starts at 1,000 RWF. Reply 1 for Mobile Money or MENU to start again.",
    sw: "Malipo ya kadi yanaanzia 1,000 RWF. Jibu 1 kwa Mobile Money au MENU kuanza upya.",
    fr: "Le paiement par carte commence à 1 000 RWF. Répondez 1 pour Mobile Money ou MENU pour recommencer.",
  },
  choosePaymentMethod: {
    rw: "Andika 1 kuri Mobile Money cyangwa 2 ku ikarita ya banki.", en: "Reply 1 for Mobile Money or 2 for bank card.",
    sw: "Jibu 1 kwa Mobile Money au 2 kwa kadi ya benki.", fr: "Répondez 1 pour Mobile Money ou 2 pour carte bancaire.",
  },
  invalidPayerPhone: {
    rw: "Andika nimero nyayo ya MTN Mobile Money yo mu Rwanda (2507…).",
    en: "Enter a valid Rwanda MTN Mobile Money number with country code (2507…).",
    sw: "Weka namba sahihi ya MTN Mobile Money ya Rwanda (2507…).",
    fr: "Saisissez un numéro MTN Mobile Money du Rwanda valide (2507…).",
  },
  purchaseCancelled: {
    rw: "Kugura byahagaritswe. Nta bwishyu bushya bwasabwe.",
    en: "Purchase cancelled. No new payment was requested.",
    sw: "Ununuzi umeghairiwa. Hakuna malipo mapya yaliyoombwa.",
    fr: "Achat annulé. Aucun nouveau paiement n'a été demandé.",
  },
  quoteExpired: {
    rw: "Igiciro cyarengeje igihe. Andika MENU wongere utangire.",
    en: "The quote expired. Reply MENU to begin again.",
    sw: "Bei imeisha muda. Jibu MENU kuanza tena.",
    fr: "Le devis a expiré. Répondez MENU pour recommencer.",
  },
  cardCheckout: {
    rw: "Kwishyura n'ikarita mu mutekano: {url}\nIkarita nta yasubizwa. Rangiza kwishyura.",
    en: "Secure bank-card checkout: {url}\nNo cashback is applied to card payments. Complete checkout.",
    sw: "Malipo salama ya kadi: {url}\nHakuna cashback kwa malipo ya kadi. Kamilisha malipo.",
    fr: "Paiement sécurisé par carte : {url}\nPas de cashback sur les paiements par carte. Finalisez le paiement.",
  },
  cardPreparing: {
    rw: "Kwishyura n'ikarita birimo gutegurwa.", en: "Secure bank-card checkout is being prepared.",
    sw: "Malipo ya kadi yanaandaliwa.", fr: "Le paiement par carte est en préparation.",
  },
  mobileMoneyRequested: {
    rw: "{provider} yasabye kwishyura {amount} RWF. Emeza kuri telefoni yawe.",
    en: "{provider} payment prompt requested for {amount} RWF. Approve it on your phone.",
    sw: "Ombi la malipo la {provider} limetumwa kwa {amount} RWF. Idhinisha kwenye simu yako.",
    fr: "Demande de paiement {provider} envoyée pour {amount} RWF. Approuvez-la sur votre téléphone.",
  },
  noPromptAdvice: {
    rw: "Niba prompt itabonetse, reba transactions zitegereje muri Mobile Money. Ntukongere gusaba ubwishyu mu gihe bugitegereje.",
    en: "If no prompt appears, check pending transactions in your Mobile Money app. Do not retry while this request is pending.",
    sw: "Ikiwa ombi halionekani, angalia miamala inayosubiri kwenye Mobile Money. Usijaribu tena ombi hili likisubiri.",
    fr: "Si aucune demande n'apparaît, vérifiez les transactions en attente dans Mobile Money. Ne réessayez pas pendant l'attente.",
  },
  receiptNotice: {
    rw: "Inyemezabwishyu ya PDF izoherezwa serivisi imaze gutangwa kandi API itanga serivisi imaze kwemeza buri kohereza. Ibi ntibyemeza ukwabyo ko amafaranga yageze kuri konti yakiriye.",
    en: "Your PDF receipt will be sent after service delivery and a separate provider check confirms every transfer. This does not independently verify the recipient's wallet balance.",
    sw: "Risiti ya PDF itatumwa hadi huduma itolewe na ukaguzi tofauti wa mtoa huduma uthibitishe kila uhamisho. Hii haithibitishi salio la pochi ya mpokeaji.",
    fr: "Votre reçu PDF sera envoyé après la livraison du service et une vérification distincte du fournisseur confirmant chaque transfert. Cela ne vérifie pas indépendamment le solde du portefeuille du destinataire.",
  },
  reference: { rw: "Nomero {reference}.", en: "Reference {reference}.", sw: "Kumbukumbu {reference}.", fr: "Référence {reference}." },
  delivered: {
    rw: "Serivisi yatanzwe. Nomero {reference}.", en: "Service delivered. Reference {reference}.",
    sw: "Huduma imetolewa. Kumbukumbu {reference}.", fr: "Service livré. Référence {reference}.",
  },
  cashbackPaid: {
    rw: " {amount} RWF yemejwe ko yageze kuri Mobile Money yawe. Ref {id}.",
    en: " Cashback {amount} RWF receipt verified in Mobile Money. Ref {id}.",
    sw: " Imethibitishwa kuwa cashback ya {amount} RWF imeingia Mobile Money yako. Ref {id}.",
    fr: " La réception de {amount} RWF de cashback est vérifiée dans Mobile Money. Réf. {id}.",
  },
  cashbackProviderConfirmed: {
    rw: " API yemeje kohereza cashback ya {amount} RWF; ntibyemejwe ukwabyo ko yageze kuri konti yawe. Ref {id}.",
    en: " The provider confirms the {amount} RWF cashback transfer; wallet receipt is not independently verified. Provider ref {id}.",
    sw: " Mtoa huduma amethibitisha uhamisho wa cashback ya {amount} RWF; kupokelewa kwenye pochi hakujathibitishwa tofauti. Kumb. ya mtoa huduma {id}.",
    fr: " Le fournisseur confirme le transfert du cashback de {amount} RWF ; la réception dans le portefeuille n'est pas vérifiée séparément. Réf. fournisseur {id}.",
  },
  cashbackSending: {
    rw: " {amount} RWF birimo koherezwa kuri Mobile Money yawe.",
    en: " Cashback {amount} RWF is being sent to your Mobile Money.",
    sw: " Cashback {amount} RWF inatumwa kwenye Mobile Money yako.",
    fr: " Le cashback de {amount} RWF est en cours d'envoi sur votre Mobile Money.",
  },
  paymentFailed: {
    rw: "Kwishyura byanze. Nta serivisi yatanzwe. Andika MENU wongere utangire.",
    en: "Payment failed. No utility was delivered. You can start again from MENU.",
    sw: "Malipo yameshindwa. Hakuna huduma iliyotolewa. Anza tena kwa MENU.",
    fr: "Paiement échoué. Aucun service livré. Recommencez avec MENU.",
  },
  deliveryFailed: {
    rw: "Ubwishyu bwakiriwe ariko gutanga serivisi bikeneye ubufasha. Ntiwongere kwishyura. Nomero {reference}.",
    en: "Payment received, but delivery needs support. Do not pay again. Reference {reference}.",
    sw: "Malipo yamepokelewa, lakini utoaji unahitaji msaada. Usilipe tena. Kumbukumbu {reference}.",
    fr: "Paiement reçu, mais la livraison nécessite le support. Ne payez pas à nouveau. Référence {reference}.",
  },
  fulfilling: {
    rw: "Ubwishyu bwakiriwe. Serivisi irimo gutangwa. Inyemezabwishyu ya PDF izoherezwa kuri WhatsApp.",
    en: "Payment received. The service network is confirming delivery. We will send your PDF receipt on WhatsApp when delivery is confirmed.",
    sw: "Malipo yamepokelewa. Huduma inatolewa. Tutatuma risiti ya PDF kwenye WhatsApp.",
    fr: "Paiement reçu. La livraison est en cours de confirmation. Nous enverrons le reçu PDF sur WhatsApp.",
  },
  cardReady: {
    rw: "Kwishyura n'ikarita biriteguye. Fungura {url} wishyure {amount} RWF. Nta yasubizwa. Inyemezabwishyu ya PDF izoherezwa kuri WhatsApp.",
    en: "Secure card checkout is ready. Open {url} to pay {amount} RWF. No cashback. Your PDF receipt will be sent on WhatsApp after payment and delivery are confirmed.",
    sw: "Malipo ya kadi yako tayari. Fungua {url} kulipa {amount} RWF. Hakuna cashback. Risiti ya PDF itatumwa kwenye WhatsApp.",
    fr: "Le paiement par carte est prêt. Ouvrez {url} pour payer {amount} RWF. Pas de cashback. Le reçu PDF sera envoyé sur WhatsApp.",
  },
  confirming: {
    rw: "Ubwishyu burimo kwemezwa. Emeza kuri telefoni niba bigisaba. Ntiwishyure kabiri. Inyemezabwishyu ya PDF izoherezwa kuri WhatsApp.",
    en: "Payment is being confirmed. Approve the Mobile Money prompt if it is still open. Do not pay twice. Your PDF receipt will be sent on WhatsApp after delivery is confirmed.",
    sw: "Malipo yanathibitishwa. Idhinisha ombi la Mobile Money kama bado liko wazi. Usilipe mara mbili. Risiti ya PDF itatumwa kwenye WhatsApp.",
    fr: "Paiement en cours de confirmation. Approuvez la demande Mobile Money si elle est ouverte. Ne payez pas deux fois. Le reçu PDF sera envoyé sur WhatsApp.",
  },
  continueMenu: { rw: "Andika MENU ukomeze.", en: "Reply MENU to continue.", sw: "Jibu MENU kuendelea.", fr: "Répondez MENU pour continuer." },
  unavailable: {
    rw: "Serivisi ntiboneka by'agateganyo. Nta bwishyu bushya bwasabwe. Andika MENU wongere ugerageze cyangwa SUPPORT ubone ubufasha.",
    en: "The service is temporarily unavailable. No new payment was requested. Reply MENU to try again or SUPPORT for help.",
    sw: "Huduma haipatikani kwa muda. Hakuna malipo mapya yaliyoombwa. Jibu MENU kujaribu tena au SUPPORT kwa msaada.",
    fr: "Service temporairement indisponible. Aucun nouveau paiement demandé. Répondez MENU pour réessayer ou SUPPORT pour de l'aide.",
  },
  ussdTimedOut: {
    rw: "Igihe cyarangiye. Kanda *797# wongere utangire.",
    en: "This session timed out. Dial *797# again to start a new session.",
    sw: "Muda wa kipindi umeisha. Piga *797# kuanza upya.",
    fr: "La session a expiré. Composez *797# pour recommencer.",
  },
  whatsappTimedOut: {
    rw: "Igihe cyarangiye. Andika MENU wongere utangire.",
    en: "This conversation timed out. Reply MENU to start again.",
    sw: "Mazungumzo yameisha muda. Jibu MENU kuanza tena.",
    fr: "La conversation a expiré. Répondez MENU pour recommencer.",
  },
  receiptCaption: {
    rw: "Murakoze kwishyura BEPAY POCHI APP ifatanyije na EJOHEZA. Inyemezabwishyu yawe iri muri dosiye ya PDF yometse kuri ubu butumwa.",
    en: "Thank you for paying with BEPAY POCHI APP in partnership with EJOHEZA. Your receipt is the attached PDF.",
    sw: "Asante kwa kulipa na BEPAY POCHI APP kwa ushirikiano na EJOHEZA. Risiti yako ni PDF iliyoambatishwa.",
    fr: "Merci d'avoir payé avec BEPAY POCHI APP en partenariat avec EJOHEZA. Votre reçu est le PDF joint.",
  },
  receiptNumber: {
    rw: "Inyemezabwishyu ya PDF yometse hano. Nomero {number}.",
    en: "PDF receipt attached. Number {number}.",
    sw: "Risiti ya PDF imeambatishwa. Namba {number}.",
    fr: "Reçu PDF joint. Numéro {number}.",
  },
  electricityToken: {
    rw: "TOKEN y'amashanyarazi: {token}", en: "Electricity TOKEN: {token}",
    sw: "TOKENI ya umeme: {token}", fr: "TOKEN électricité : {token}",
  },
  units: { rw: "Ingano: {units}", en: "Units: {units}", sw: "Units: {units}", fr: "Unités : {units}" },
} satisfies Record<string, Entry>;

export type MessageKey = keyof typeof M;
export type ChannelMessageOverrides = Partial<Record<MessageKey, Partial<Entry>>>;
export type ChannelMessageCopyRow = Entry & { key: MessageKey };

const channelMessageOverrides: ChannelMessageOverrides = {};
const MESSAGE_KEYS = Object.keys(M) as MessageKey[];

function placeholderNames(value: string): string {
  return [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]!).sort().join(",");
}

function validMessageText(key: MessageKey, locale: ChannelLocale, value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 1200 &&
    !value.includes("\u0000") && placeholderNames(value) === placeholderNames(M[key][locale]);
}

export function currentChannelMessageCopy(): ChannelMessageCopyRow[] {
  return MESSAGE_KEYS.map(key => ({
    key,
    ...Object.fromEntries(CHANNEL_LOCALES.map(locale =>
      [locale, channelMessageOverrides[key]?.[locale] ?? M[key][locale]])) as Entry,
  }));
}

/** Validate a full admin save; placeholders cannot be removed or silently lost. */
export function validateChannelMessageCopy(value: unknown): ChannelMessageOverrides | null {
  if (!Array.isArray(value) || value.length !== MESSAGE_KEYS.length) return null;
  const result: ChannelMessageOverrides = {};
  const seen = new Set<string>();
  for (const candidate of value) {
    if (!candidate || typeof candidate !== "object") return null;
    const row = candidate as Record<string, unknown>;
    if (typeof row.key !== "string" || !MESSAGE_KEYS.includes(row.key as MessageKey) || seen.has(row.key)) return null;
    const key = row.key as MessageKey;
    seen.add(key);
    for (const locale of CHANNEL_LOCALES) {
      if (!validMessageText(key, locale, row[locale])) return null;
      if (row[locale] !== M[key][locale]) {
        result[key] ??= {};
        result[key]![locale] = row[locale];
      }
    }
  }
  return seen.size === MESSAGE_KEYS.length ? result : null;
}

/** Replace the process copy from a validated administrator version. */
export function applyChannelMessageOverrides(value: unknown): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid customer message copy.");
  const source = value as Record<string, unknown>;
  const next: ChannelMessageOverrides = {};
  for (const [rawKey, rawLocales] of Object.entries(source)) {
    if (!MESSAGE_KEYS.includes(rawKey as MessageKey) || !rawLocales || typeof rawLocales !== "object" || Array.isArray(rawLocales)) {
      throw new Error("Invalid customer message copy.");
    }
    const key = rawKey as MessageKey;
    const locales = rawLocales as Record<string, unknown>;
    for (const locale of Object.keys(locales)) {
      if (!CHANNEL_LOCALES.includes(locale as ChannelLocale) ||
          !validMessageText(key, locale as ChannelLocale, locales[locale])) throw new Error("Invalid customer message copy.");
      if (locales[locale] !== M[key][locale as ChannelLocale]) {
        next[key] ??= {};
        next[key]![locale as ChannelLocale] = locales[locale] as string;
      }
    }
  }
  for (const key of MESSAGE_KEYS) delete channelMessageOverrides[key];
  Object.assign(channelMessageOverrides, next);
}

export function tr(locale: ChannelLocale, key: MessageKey, vars: Vars = {}): string {
  const template = channelMessageOverrides[key]?.[locale] ?? M[key][locale] ?? M[key].en;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => (name in vars ? String(vars[name]) : ""));
}

// Phrases that end a USSD session, in every supported language.
export const TERMINAL_MESSAGE_KEYS: MessageKey[] = [
  "ussdTimedOut", "whatsappTimedOut", "delivered", "paymentFailed", "cancelled", "purchaseCancelled",
];

export function isTerminalChannelMessage(message: string): boolean {
  return TERMINAL_MESSAGE_KEYS.some(key => CHANNEL_LOCALES.some(locale => {
    const head = tr(locale, key).split(/[.{]/)[0]!.trim();
    return head.length >= 6 && message.includes(head);
  }));
}
