/** Checkout addresses kept in this browser (guests too), newest first. No payment data is stored. */
export type SavedAddress = {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  postal: string;
  country: string;
};

const KEY = "marina-muse-addresses";
const MAX = 10;

export function loadAddresses(): SavedAddress[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? (list as SavedAddress[]).filter((a) => a && a.id && a.address) : [];
  } catch {
    return [];
  }
}

function store(list: SavedAddress[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    /* storage full or blocked */
  }
}

const same = (a: Omit<SavedAddress, "id">, b: Omit<SavedAddress, "id">) =>
  (["name", "address", "city", "state", "postal", "country"] as const).every(
    (k) => a[k].trim().toLowerCase() === b[k].trim().toLowerCase()
  );

/** Adds the address, or moves an identical one to the top with fresh contact details. */
export function saveAddress(input: Omit<SavedAddress, "id">): SavedAddress[] {
  const list = loadAddresses();
  const hit = list.find((a) => same(a, input));
  const entry: SavedAddress = { ...input, id: hit?.id ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` };
  const next = [entry, ...list.filter((a) => a.id !== entry.id)];
  store(next);
  return next.slice(0, MAX);
}

export function removeAddress(id: string): SavedAddress[] {
  const next = loadAddresses().filter((a) => a.id !== id);
  store(next);
  return next;
}
