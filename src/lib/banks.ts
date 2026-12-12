// The 30 most-used banks in India, public and private. Logos are loaded from the
// internet (the bank's own site icon) by the browser; if one can't load, the UI
// falls back to the bank's initials.
export type Bank = { name: string; short: string; domain: string; kind: "Public" | "Private" };

export const BANKS: Bank[] = [
  { name: "State Bank of India", short: "SBI", domain: "sbi.co.in", kind: "Public" },
  { name: "Punjab National Bank", short: "PNB", domain: "pnbindia.in", kind: "Public" },
  { name: "Bank of Baroda", short: "BoB", domain: "bankofbaroda.in", kind: "Public" },
  { name: "Canara Bank", short: "Canara", domain: "canarabank.com", kind: "Public" },
  { name: "Union Bank of India", short: "Union", domain: "unionbankofindia.co.in", kind: "Public" },
  { name: "Bank of India", short: "BoI", domain: "bankofindia.co.in", kind: "Public" },
  { name: "Indian Bank", short: "Indian", domain: "indianbank.in", kind: "Public" },
  { name: "Central Bank of India", short: "Central", domain: "centralbankofindia.co.in", kind: "Public" },
  { name: "Indian Overseas Bank", short: "IOB", domain: "iob.in", kind: "Public" },
  { name: "UCO Bank", short: "UCO", domain: "ucobank.com", kind: "Public" },
  { name: "Bank of Maharashtra", short: "BoM", domain: "bankofmaharashtra.in", kind: "Public" },
  { name: "Punjab & Sind Bank", short: "P&SB", domain: "psbindia.com", kind: "Public" },
  { name: "HDFC Bank", short: "HDFC", domain: "hdfcbank.com", kind: "Private" },
  { name: "ICICI Bank", short: "ICICI", domain: "icicibank.com", kind: "Private" },
  { name: "Axis Bank", short: "Axis", domain: "axisbank.com", kind: "Private" },
  { name: "Kotak Mahindra Bank", short: "Kotak", domain: "kotak.com", kind: "Private" },
  { name: "IndusInd Bank", short: "IndusInd", domain: "indusind.com", kind: "Private" },
  { name: "Yes Bank", short: "Yes", domain: "yesbank.in", kind: "Private" },
  { name: "IDFC FIRST Bank", short: "IDFC", domain: "idfcfirstbank.com", kind: "Private" },
  { name: "Federal Bank", short: "Federal", domain: "federalbank.co.in", kind: "Private" },
  { name: "South Indian Bank", short: "SIB", domain: "southindianbank.com", kind: "Private" },
  { name: "RBL Bank", short: "RBL", domain: "rblbank.com", kind: "Private" },
  { name: "Bandhan Bank", short: "Bandhan", domain: "bandhanbank.com", kind: "Private" },
  { name: "IDBI Bank", short: "IDBI", domain: "idbibank.in", kind: "Private" },
  { name: "AU Small Finance Bank", short: "AU", domain: "aubank.in", kind: "Private" },
  { name: "Karur Vysya Bank", short: "KVB", domain: "kvb.co.in", kind: "Private" },
  { name: "City Union Bank", short: "CUB", domain: "cityunionbank.com", kind: "Private" },
  { name: "Karnataka Bank", short: "KBL", domain: "karnatakabank.com", kind: "Private" },
  { name: "Jammu & Kashmir Bank", short: "J&K", domain: "jkbank.com", kind: "Private" },
  { name: "DCB Bank", short: "DCB", domain: "dcbbank.com", kind: "Private" },
];

export const bankByName = (name: string) => BANKS.find((b) => b.name.toLowerCase() === name.trim().toLowerCase());
/** A bank's site icon, fetched from the internet. */
export const bankLogoUrl = (domain: string) => `https://www.google.com/s2/favicons?domain=${domain}&sz=128`;
