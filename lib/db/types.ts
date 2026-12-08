import type { ObjectId } from "mongodb";

export type UserRole = "customer" | "wholesale" | "admin" | "staff";

export type StaffPermissions = {
  access: "full" | "limited";
  canAddProduct: boolean;
  canDelete: boolean;
  restricted: boolean;
};

export type DbUser = {
  _id?: ObjectId;
  email: string;
  name: string;
  passwordHash?: string;
  role: UserRole;
  googleId?: string;
  wholesaleProfileComplete?: boolean;
  /** Blocks storefront and admin sign-in. */
  restricted?: boolean;
  /** False until the signup email code is confirmed. Missing means already verified. */
  emailVerified?: boolean;
  phone?: string;
  address?: string;
  permissions?: StaffPermissions;
  createdAt: Date;
  updatedAt: Date;
};

export type WholesaleApplication = {
  _id?: ObjectId;
  userId: ObjectId;
  email: string;
  company: string;
  contact: string;
  phone: string;
  address?: string;
  website?: string;
  businessType: string;
  taxId: string;
  productInterest: string;
  productInterestOther?: string;
  status: "pending" | "approved" | "rejected";
  createdAt: Date;
};

export type BulkQuote = {
  _id?: ObjectId;
  userId: ObjectId;
  email: string;
  product: string;
  productOther?: string;
  quantity: number;
  logoEngraving?: string;
  packaging: string;
  destinationCountry: string;
  requiredDeliveryDate?: string;
  incoterm: string;
  status: "new" | "quoted" | "won" | "closed";
  createdAt: Date;
};

export type ContactMessage = {
  _id?: ObjectId;
  userId?: ObjectId;
  kind: "retail" | "wholesale";
  name: string;
  email: string;
  phone?: string;
  company?: string;
  subject: string;
  message: string;
  createdAt: Date;
  /** Admin inbox (Contact tab). Missing = "new". */
  status?: "new" | "open" | "replied" | "closed";
  /** Email replies sent to the customer from the admin. */
  replies?: { at: Date; by: string; text: string }[];
  /** Internal notes, only visible to the team. */
  notes?: { at: Date; by: string; text: string }[];
  updatedAt?: Date;
};

export type ReturnRequest = {
  _id?: ObjectId;
  userId?: ObjectId;
  orderNumber: string;
  customerName: string;
  productName: string;
  reason: string;
  email: string;
  status: "new" | "approved" | "received" | "refunded" | "closed";
  createdAt: Date;
};

export type Testimonial = {
  _id?: ObjectId;
  title: string;
  body: string;
  name: string;
  location: string;
  product: string;
  published: boolean;
  /** When true, review appears on the home page carousel. */
  showOnHome: boolean;
  sortOrder: number;
  createdAt: Date;
};

export type AdminProduct = {
  _id?: ObjectId;
  slug: string;
  name: string;
  sku: string;
  price: number;
  compareAt?: number;
  wholesaleFrom?: number;
  /** Wholesale shelf prices in USD. `wholesaleFrom` is Everywhere else. */
  wholesalePriceIndia?: number;
  wholesalePriceUs?: number;
  /** Retail stock (or the only stock for single-channel listings). */
  quantity?: number;
  /** Separate wholesale stock for products listed on both retail and wholesale. */
  wholesaleQuantity?: number;
  /** Manually prevent retail/B2C purchases, independently of quantity. */
  b2cOutOfStock?: boolean;
  /** Manually mark wholesale/B2B listing unavailable. */
  b2bOutOfScope?: boolean;
  image: string;
  description: string;
  channel: "retail" | "wholesale" | "both";
  stock: "in-stock" | "low" | "made-to-order";
  active: boolean;
  /** Show “FREE shipping” badge on retail listings. Default true when unset. */
  freeShipping?: boolean;
  categories?: string[];
  imageAdjust?: { zoom: number; brightness: number; contrast: number; exposure?: number; shadows?: number; highlights?: number; blacks?: number; whites?: number; saturation?: number; temperature?: number; sharpness?: number; clarity?: number };
  colors?: string[];
  materials?: string[];
  sizes?: string[];
  /** Etsy-style priced options (e.g. Size: 12 inch / 18 inch with their own Customer + Wholesale price). */
  /** First version (single variation). Read for old listings; new saves use `variations`. */
  variation?: import("@/lib/variations").Variation | null;
  /** Etsy-style variations (max 2), see lib/variations.ts. */
  variations?: import("@/lib/variations").Variation[];
  /** Product video (/api/media/… MP4/WebM/MOV), shown on the product page. */
  video?: string;
  images?: { url: string; name: string; color: string; text: string; textX?: number; textY?: number; adjust?: AdminProduct["imageAdjust"] }[];
  tags?: string[];
  /** Regional shelf prices in USD. `price` is Everywhere else. */
  priceIndia?: number;
  priceUs?: number;
  featured?: boolean;
  /** Listing renewal date shown in the admin grid. */
  renewsAt?: string;
  personalisationPrice?: number | null;
  listedBy?: { userId: string; name: string; email: string };
  createdAt: Date;
  updatedAt: Date;
};

/** Listing state (renew / deactivate) for built-in catalogue products that have no `products` doc. */
export type CatalogOverride = {
  _id?: ObjectId;
  slug: string;
  active?: boolean;
  featured?: boolean;
  renewsAt?: string;
  /** Built-in catalogue item deleted by an admin: hidden from the shop and from the admin list. */
  deleted?: boolean;
  updatedAt?: Date;
};
