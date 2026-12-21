/**
 * Country-aware shipping-address rules shared by the checkout form (browser) and the PayPal order route (server).
 * Pure module with no imports, so it runs in the browser, in Next routes and in `npm run check:paypal`.
 *
 * Why: PayPal validates the shipping address we send with SET_PROVIDED_ADDRESS. A free-text "California" instead of
 * "CA", or a malformed postcode, makes PayPal reject order creation before the buyer ever sees the card form.
 */

type Subdivision = { code: string; name: string };

const US_STATES: Subdivision[] = [
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"], ["CA", "California"], ["CO", "Colorado"],
  ["CT", "Connecticut"], ["DE", "Delaware"], ["DC", "District of Columbia"], ["FL", "Florida"], ["GA", "Georgia"],
  ["HI", "Hawaii"], ["ID", "Idaho"], ["IL", "Illinois"], ["IN", "Indiana"], ["IA", "Iowa"], ["KS", "Kansas"],
  ["KY", "Kentucky"], ["LA", "Louisiana"], ["ME", "Maine"], ["MD", "Maryland"], ["MA", "Massachusetts"],
  ["MI", "Michigan"], ["MN", "Minnesota"], ["MS", "Mississippi"], ["MO", "Missouri"], ["MT", "Montana"],
  ["NE", "Nebraska"], ["NV", "Nevada"], ["NH", "New Hampshire"], ["NJ", "New Jersey"], ["NM", "New Mexico"],
  ["NY", "New York"], ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"], ["OK", "Oklahoma"],
  ["OR", "Oregon"], ["PA", "Pennsylvania"], ["RI", "Rhode Island"], ["SC", "South Carolina"], ["SD", "South Dakota"],
  ["TN", "Tennessee"], ["TX", "Texas"], ["UT", "Utah"], ["VT", "Vermont"], ["VA", "Virginia"], ["WA", "Washington"],
  ["WV", "West Virginia"], ["WI", "Wisconsin"], ["WY", "Wyoming"], ["PR", "Puerto Rico"], ["GU", "Guam"],
  ["VI", "U.S. Virgin Islands"], ["AS", "American Samoa"], ["MP", "Northern Mariana Islands"],
  ["AA", "Armed Forces Americas"], ["AE", "Armed Forces Europe"], ["AP", "Armed Forces Pacific"],
].map(([code, name]) => ({ code, name }));

const CA_PROVINCES: Subdivision[] = [
  ["AB", "Alberta"], ["BC", "British Columbia"], ["MB", "Manitoba"], ["NB", "New Brunswick"],
  ["NL", "Newfoundland and Labrador"], ["NS", "Nova Scotia"], ["NT", "Northwest Territories"], ["NU", "Nunavut"],
  ["ON", "Ontario"], ["PE", "Prince Edward Island"], ["QC", "Quebec"], ["SK", "Saskatchewan"], ["YT", "Yukon"],
].map(([code, name]) => ({ code, name }));

const AU_STATES: Subdivision[] = [
  ["ACT", "Australian Capital Territory"], ["NSW", "New South Wales"], ["NT", "Northern Territory"],
  ["QLD", "Queensland"], ["SA", "South Australia"], ["TAS", "Tasmania"], ["VIC", "Victoria"], ["WA", "Western Australia"],
].map(([code, name]) => ({ code, name }));

type CountryRule = {
  /** Countries where PayPal expects a coded state/province: the form shows a dropdown and the code is sent. */
  subdivisions?: Subdivision[];
  /** Label for the region field. */
  regionLabel?: string;
  /** Postal code pattern (tested after normalisation). Omitted = any non-empty value up to 20 chars. */
  postal?: RegExp;
  /** Country does not use postal codes: field is optional and omitted from PayPal when blank. */
  noPostal?: boolean;
  postalOptional?: boolean;
  postalLabel?: string;
  postalExample?: string;
  /** Normalise the postal code before testing (spacing, case). */
  normalisePostal?: (v: string) => string;
};

const upper = (v: string) => v.toUpperCase().replace(/\s+/g, " ").trim();
/** Insert a space before the last 3 characters (UK, Canada style). */
const spaced = (v: string) => {
  const c = v.toUpperCase().replace(/\s+/g, "");
  return c.length > 3 ? `${c.slice(0, -3)} ${c.slice(-3)}` : c;
};
const digitsGap = (head: number) => (v: string) => {
  const c = v.replace(/\s+/g, "");
  return /^\d+$/.test(c) && c.length > head ? `${c.slice(0, head)} ${c.slice(head)}` : upper(v);
};

const RULES: Record<string, CountryRule> = {
  US: { subdivisions: US_STATES, regionLabel: "State", postal: /^\d{5}(-\d{4})?$/, postalLabel: "ZIP code", postalExample: "10001" },
  CA: { subdivisions: CA_PROVINCES, regionLabel: "Province", postal: /^[ABCEGHJ-NPRSTVXY]\d[A-Z] \d[A-Z]\d$/, normalisePostal: spaced, postalExample: "K1A 0B1" },
  AU: { subdivisions: AU_STATES, regionLabel: "State / territory", postal: /^\d{4}$/, postalExample: "2000" },
  GB: {
    regionLabel: "County (optional)",
    // Standard UK postcode formats incl. GIR 0AA; BFPO not supported for shipping.
    postal: /^(GIR 0AA|[A-PR-UWYZ]([0-9]{1,2}|[A-HK-Y][0-9]{1,2}|[0-9][A-HJKS-UW]|[A-HK-Y][0-9][ABEHMNPRV-Y]) [0-9][ABD-HJLNP-UW-Z]{2})$/,
    normalisePostal: spaced,
    postalLabel: "Postcode",
    postalExample: "SW1A 1AA",
  },
  IE: { regionLabel: "County (optional)", postal: /^([AC-FHKNPRTV-Y]\d{2}|D6W) [0-9AC-FHKNPRTV-Y]{4}$/, normalisePostal: (v) => v.toUpperCase().replace(/\s+/g, "").replace(/^(.{3})(.{4})$/, "$1 $2"), postalOptional: true, postalLabel: "Eircode (optional)", postalExample: "D02 X285" },
  DE: { postal: /^\d{5}$/, postalLabel: "Postleitzahl", postalExample: "10115" },
  FR: { postal: /^\d{5}$/, postalExample: "75001" },
  IT: { regionLabel: "Province (optional)", postal: /^\d{5}$/, postalExample: "00118" },
  ES: { regionLabel: "Province (optional)", postal: /^\d{5}$/, postalExample: "28001" },
  NL: { postal: /^\d{4} [A-Z]{2}$/, normalisePostal: (v) => v.toUpperCase().replace(/\s+/g, "").replace(/^(\d{4})([A-Z]{2})$/, "$1 $2"), postalExample: "1012 AB" },
  BE: { postal: /^\d{4}$/, postalExample: "1000" },
  AT: { postal: /^\d{4}$/, postalExample: "1010" },
  CH: { postal: /^\d{4}$/, postalExample: "8001" },
  DK: { postal: /^\d{4}$/, postalExample: "1050" },
  NO: { postal: /^\d{4}$/, postalExample: "0150" },
  SE: { postal: /^\d{3} \d{2}$/, normalisePostal: digitsGap(3), postalExample: "111 22" },
  FI: { postal: /^\d{5}$/, postalExample: "00100" },
  PL: { postal: /^\d{2}-\d{3}$/, normalisePostal: (v) => v.replace(/\s+/g, "").replace(/^(\d{2})(\d{3})$/, "$1-$2"), postalExample: "00-001" },
  PT: { postal: /^\d{4}-\d{3}$/, normalisePostal: (v) => v.replace(/\s+/g, "").replace(/^(\d{4})(\d{3})$/, "$1-$2"), postalExample: "1000-001" },
  GR: { postal: /^\d{3} \d{2}$/, normalisePostal: digitsGap(3), postalExample: "105 57" },
  CZ: { postal: /^\d{3} \d{2}$/, normalisePostal: digitsGap(3), postalExample: "110 00" },
  HU: { postal: /^\d{4}$/, postalExample: "1051" },
  IN: { regionLabel: "State", postal: /^[1-9]\d{5}$/, postalLabel: "PIN code", postalExample: "110001" },
  JP: { regionLabel: "Prefecture", postal: /^\d{3}-\d{4}$/, normalisePostal: (v) => v.replace(/\s+/g, "").replace(/^(\d{3})(\d{4})$/, "$1-$2"), postalExample: "100-0001" },
  MX: { regionLabel: "State", postal: /^\d{5}$/, postalExample: "06000" },
  BR: { regionLabel: "State", postal: /^\d{5}-\d{3}$/, normalisePostal: (v) => v.replace(/\s+/g, "").replace(/^(\d{5})(\d{3})$/, "$1-$2"), postalExample: "01310-100" },
  CN: { regionLabel: "Province", postal: /^\d{6}$/, postalExample: "100000" },
  SG: { postal: /^\d{6}$/, postalExample: "018956" },
  MY: { regionLabel: "State", postal: /^\d{5}$/, postalExample: "50000" },
  KR: { postal: /^\d{5}$/, postalExample: "03187" },
  NZ: { postal: /^\d{4}$/, postalExample: "6011" },
  ZA: { regionLabel: "Province", postal: /^\d{4}$/, postalExample: "8001" },
  SA: { postal: /^\d{5}(-\d{4})?$/, postalExample: "11564" },
  HK: { noPostal: true, regionLabel: "District (optional)" },
  AE: { noPostal: true, regionLabel: "Emirate (optional)" },
  QA: { noPostal: true },
};

export function addressRule(country: string) {
  const code = country.trim().toUpperCase();
  const rule = RULES[code] ?? {};
  return {
    subdivisions: rule.subdivisions ?? null,
    regionRequired: Boolean(rule.subdivisions),
    regionLabel: rule.regionLabel ?? "State / region (optional)",
    postalRequired: !rule.noPostal && !rule.postalOptional,
    postalHidden: Boolean(rule.noPostal),
    postalLabel: rule.postalLabel ?? "Postal code",
    postalExample: rule.postalExample ?? "",
  };
}

export type AddressInput = { country: string; state: string; postal: string };
export type AddressCheck =
  | { ok: true; country: string; state: string; postal: string }
  | { ok: false; errors: Partial<Record<"country" | "state" | "postal", string>> };

/**
 * Validate and normalise the region and postal code for a country.
 * Returns the values to store and send to PayPal (state as a code where PayPal expects one; "" = omit).
 */
export function checkAddress(input: AddressInput): AddressCheck {
  const country = input.country.trim().toUpperCase();
  const errors: Partial<Record<"country" | "state" | "postal", string>> = {};
  if (!/^[A-Z]{2}$/.test(country)) return { ok: false, errors: { country: "Choose a country." } };
  const rule = RULES[country] ?? {};
  const info = addressRule(country);

  let state = input.state.trim().replace(/\s+/g, " ").slice(0, 100);
  if (rule.subdivisions) {
    const key = state.toLowerCase().replace(/\./g, "");
    const hit = rule.subdivisions.find((s) => s.code.toLowerCase() === key || s.name.toLowerCase().replace(/\./g, "") === key);
    if (!hit) errors.state = state ? `Choose a valid ${info.regionLabel.toLowerCase()}.` : `${info.regionLabel} is required.`;
    else state = hit.code;
  }

  let postal = input.postal.trim().replace(/\s+/g, " ").slice(0, 20);
  if (rule.noPostal) {
    // Not used in this country; keep what the buyer typed for our records only if it looks sane.
    postal = /^[A-Za-z0-9 -]{0,12}$/.test(postal) ? postal : "";
  } else if (!postal) {
    if (!rule.postalOptional) errors.postal = `${info.postalLabel} is required.`;
  } else {
    postal = rule.normalisePostal ? rule.normalisePostal(postal) : upper(postal);
    const pattern = rule.postal ?? /^[A-Z0-9][A-Z0-9 -]{1,18}$/;
    if (!pattern.test(postal)) {
      errors.postal = `Enter a valid ${info.postalLabel.replace(/ \(optional\)$/, "").toLowerCase()}${info.postalExample ? ` (e.g. ${info.postalExample})` : ""}.`;
    }
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, country, state, postal };
}

/**
 * The India-registered merchant account cannot receive domestic (India → India) PayPal payments, so PayPal
 * checkout is not offered for delivery addresses in India.
 */
export function paypalBlockedFor(country: string) {
  return country.trim().toUpperCase() === "IN";
}

export const INDIA_PAYPAL_MESSAGE =
  "Online card/PayPal payment isn't available for delivery addresses in India yet. Our PayPal account is registered in India, and PayPal doesn't support payments within India. Please contact us by WhatsApp or email to place an India order.";
