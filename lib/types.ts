// Shapes of the data the API returns (see backend/prisma/schema.prisma).
// Every id is a UUID string, e.g. "3f2a9c1e-5b7d-4e2a-9c1e-5b7d4e2a9c1e".
// Dates arrive as ISO strings, e.g. "2026-12-01T00:00:00.000Z".

export type ItineraryDay = {
  id?: string;
  day?: number; // 1, 2, 3 ... (set by the server from the order)
  title: string;
  description: string;
  image: string;
};

// One row of the prices table in the quotation PDF
export type Rate = { label: string; ages: string; price: number };

export type TourPackage = {
  id: string;
  title: string;
  category: string;
  badge?: string | null;
  location: string;
  description: string;
  tripType: string;
  lodging: string;
  image: string;
  price: number; // USD per adult (shown in the quotation and when booking)
  minPrice?: number | null; // lowest adult price accepted when bargaining (admins only, never sent to the website)
  quotation?: string | null; // URL of the quotation PDF
  quotationManual?: boolean; // true = the admin uploaded it, false = made from the package
  rates?: Rate[] | null; // prices in the PDF; empty = defaultRates in helpers.ts
  fairPrice: string[]; // reasons for "Why this price is fair"
  whyChoose: string[]; // reasons for "Why people choose this trip"
  active: boolean; // false = draft, hidden from the website
  route: string[];
  itinerary: ItineraryDay[];
  inclusions: string[];
  exclusions: string[];
  perks: string[];
};

// What the admin form sends when creating or editing a package
export type PackageInput = Omit<TourPackage, "id">;

export type Destination = {
  id: string;
  title: string;
  description: string;
  group: string;
  location: string;
  image: string;
  highlights: string[];
  bestTime: string;
  fromKigali: string;
  featured: boolean;
  // Choices on the booking form. Empty = the defaults for the group (see tripOptions in helpers.ts).
  travelStyles: string[];
  accommodations: string[];
  budgets: string[];
  // On the website in French / Swahili: the English name (bookings keep it, so the team reads English)
  titleEn?: string;
};

export type DestinationInput = Omit<Destination, "id" | "titleEn">;

// Worker roles are managed in Admin > Roles
export type Role = {
  id: string;
  name: string; // e.g. "Tour Guide"
  description: string;
  workerCount?: number; // how many workers have this role
};

export type RoleInput = { name: string; description: string };
export type WorkerStatus = "Active" | "On leave" | "Inactive";

export type SocialNetwork = "youtube" | "instagram" | "x" | "tiktok" | "snapchat" | "facebook";
export type Socials = Partial<Record<SocialNetwork, string>>; // full links, only the ones used

export type Worker = {
  id: string;
  name: string;
  email: string; // company email, made from the first name (e.g. jean@acaciasafarisrwanda.com). Used to log in
  personalEmail?: string | null; // the worker's own email: the forgot-password code is sent here
  phone: string;
  role: string; // name of a Role
  languages: string[];
  status: WorkerStatus;
  joined: string;
  notes?: string | null; // private, admins only
  photo?: string | null;
  // About us page
  showOnWebsite?: boolean;
  companyRole?: string | null; // title on the website, e.g. "CEO & Founder"
  bio?: string | null; // shown to visitors
  socials?: Socials;
  isAdmin: boolean; // second role: can log in to the admin panel
  isOwner?: boolean; // the main admin: cannot be deleted, manages the other admins
  permissions?: string[]; // admin areas this admin may open (lib/permissions.ts), given by the main admin
  hasPassword?: boolean; // the password itself is never sent to the browser
};

// What the admin form sends. "password" is only sent when setting a new one.
// The company email is not sent: the server makes it from the first name.
export type WorkerInput = Omit<Worker, "id" | "hasPassword" | "isOwner" | "email" | "personalEmail"> & {
  personalEmail: string;
  password?: string;
};

// A worker as visitors see them on the About us page (GET /api/team)
export type TeamMember = {
  id: string;
  name: string;
  companyRole: string | null;
  photo: string | null;
  bio: string | null;
  personalEmail: string | null;
  phone: string;
  languages: string[];
  socials: Socials;
};

export type BookingStatus = "Pending" | "Negotiating" | "Confirmed" | "Completed" | "Cancelled";
export type PaymentStatus = "Unpaid" | "Deposit" | "Paid" | "Refunded";

// One destination of a booking, with what the visitor chose for it
export type BookingDestination = {
  id?: string;
  title: string;
  travelStyle: string;
  accommodation: string;
  budget: string;
};

export type Booking = {
  id: string;
  customer: string;
  email: string;
  phone?: string | null;
  country: string;
  packageId: string | null;
  package: { id: string; title: string } | null;
  departureId?: string | null; // joined a group departure
  destinations: BookingDestination[]; // empty for a package booking
  startDate: string;
  endDate: string;
  travelers: number; // adults + children
  children: number;
  amount: number; // 0 until the admin sets the price of a destination trip
  status: BookingStatus;
  payment: PaymentStatus;
  notes?: string | null;
  createdAt: string;

  // Price and bargaining
  guests?: Guest[] | null; // package bookings: travelers per price group
  listAmount: number; // the full price when booked
  floorAmount?: number | null; // lowest total the team accepts (admins only)
  offer?: number | null; // a price proposal waiting for an answer
  offerBy?: "customer" | "team" | null; // who made it
  needsReply?: boolean; // the customer wrote last
  teamSeenAt?: string | null; // someone in the team opened the conversation ("Seen by …")
  teamSeenBy?: string | null;
  accessToken?: string; // the visitor's link: /my-booking/<accessToken>
  messages: BookingMessage[];

  // Ticket: made when the booking is confirmed (QR code in the email and on the booking page)
  ticketCode?: string | null;
  checkedInAt?: string | null; // when the QR code was scanned in Admin > Check-in
  reviewedAt?: string | null; // the traveler reviewed the trip from their booking page

  payments?: BookingPayment[]; // money received (admins only)
};

// A group departure as the website shows it: a package on a fixed date anyone can join
export type Departure = {
  id: string;
  packageId: string;
  startDate: string;
  endDate: string;
  seats: number;
  seatsLeft: number;
  travelers: number; // already going
  countries: string[]; // where they come from (never names)
  note?: string | null;
};

// Admin > Departures
export type AdminDeparture = {
  id: string;
  packageId: string;
  package: { id: string; title: string; image: string; _count: { itinerary: number } };
  startDate: string;
  endDate: string;
  seats: number;
  travelers: number; // seats taken (cancelled bookings do not count)
  bookingCount: number;
  note?: string | null;
  open: boolean;
};

export const PAYMENT_METHODS =["Bank transfer", "Mobile Money", "Card", "Cash", "PayPal", "Other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

// Money received for a booking, recorded in Admin > Bookings
export type BookingPayment = {
  id: string;
  amount: number;
  method: PaymentMethod;
  paidAt: string; // the day the money arrived
  reference?: string | null; // transaction / receipt number
  note?: string | null;
  recordedBy: string;
  createdAt: string;
};

// Travelers in one price group of a package, e.g. 2 adults at $1,450
export type Guest = { label: string; ages: string; count: number; price: number };

// One message of the conversation on a booking
export type BookingMessage = {
  id: string;
  sender: "customer" | "team";
  authorName: string;
  text: string;
  offer?: number | null; // a price proposed with this message
  event?: "offer" | "accepted" | null;
  attachments?: ChatAttachment[]; // photos / files sent with the message
  createdAt: string;
};

// A file sent in the booking chat
export type ChatAttachment = {
  name: string; // "passport.jpg", "7-Day Gorilla Trekking Adventure - Quotation.pdf"
  type: string; // "image/jpeg", "application/pdf"…
  size: number; // bytes (0 = unknown, e.g. a quotation)
  key?: string; // a private chat file: opened through the booking's /files/<key> route
  url?: string; // a public file (quotation PDF)
};

// What a visitor sees on their booking page (GET /api/bookings/track/<token>)
export type PublicBooking = Omit<
  Booking,
  "phone" | "packageId" | "package" | "notes" | "floorAmount" | "needsReply" | "accessToken" | "payments"
> & {
  package: { id: string; title: string; image: string; location: string; _count: { itinerary: number } } | null;
};

export type Message = {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  subject: string;
  body: string;
  source: "Contact form" | "Booking request" | "WhatsApp" | "Quotation request" | "Newsletter";
  read: boolean;
  starred: boolean;
  receivedAt: string;
};

export type MessageInput = {
  name: string;
  email: string;
  phone?: string;
  subject: string;
  body: string;
  source?: Message["source"];
};

export type ReviewStatus = "Pending" | "Published" | "Hidden";

export type Review = {
  id: string;
  name: string;
  country: string;
  rating: number;
  packageTitle?: string | null;
  text: string;
  status: ReviewStatus;
  createdAt: string;
};

// An album of the gallery page (Admin > Gallery): a name, a description and its photos
export type GalleryAlbum = {
  id: string;
  name: string;
  description: string;
  coverId: string | null; // the photo chosen for its card (null = its newest photo)
  cover: string | null; // the card's picture (a photo URL), null while the album is empty
  photoCount: number;
  createdAt: string;
  // public: everyone sees the photos · private: they need the password · hybrid: some photos public, some private
  visibility: AlbumVisibility;
  publicCount?: number; // website: the photos everyone may see (photoCount counts every photo)
  password?: string | null; // admin only: opens the private photos
};

export type AlbumVisibility = "public" | "private" | "hybrid";

// visibility and password: left out = unchanged
export type GalleryAlbumInput = { name: string; description: string; coverId?: string | null; visibility?: AlbumVisibility; password?: string | null };

export type GalleryItem = {
  id: string;
  title: string;
  albumId: string;
  location?: string | null;
  image: string;
  createdAt: string;
  private?: boolean; // admin only: a private photo (image is a preview link that works for a few hours)
};

export type GalleryInput = Omit<GalleryItem, "id" | "createdAt" | "private">;

// Gallery page: a private or hybrid album opened with its password. Downloads carry our logo.
export type TripAlbum = {
  id: string;
  name: string;
  description: string;
  visibility: AlbumVisibility;
  zip: string; // every photo in a zip (add &ids=a,b for some)
  photos: TripPhoto[];
};

export type TripPhoto = {
  id: string;
  title: string;
  location: string | null;
  createdAt: string;
  private: boolean;
  preview: string; // shown on the page
  download: string; // full size
};

// Storage buckets in Neon (see backend/src/storage/storage.service.ts)
export type Bucket = "tourpackages" | "destinations" | "gallery" | "workers";

// Admin > Calendar: a to-do for the team on a day (trips and payments come from the bookings)
export type AdminReminder = {
  id: string;
  title: string;
  date: string; // "2026-11-12T00:00:00.000Z": the day
  time: string | null; // "14:30"
  notes: string | null;
  bookingId: string | null;
  booking: { id: string; customer: string } | null;
  done: boolean;
  doneAt: string | null;
  doneBy: string | null;
  createdBy: string;
  createdAt: string;
};

export type AdminReminderInput = {
  title: string;
  date: string; // "2026-11-12"
  time?: string | null;
  notes?: string | null;
  bookingId?: string | null;
};

// Admin > Trips: a special trip planned by the team, with its own page on the website
export type TripDay = { title: string; description: string };

// One price option and what it covers, e.g. "Comfort · $2,400 per person"
export type TripPrice = {
  name: string;
  price: number; // in the trip's currency
  unit: string; // "per person", "per couple"…
  description: string;
  popular: boolean; // highlighted as "Most popular"
  included: string[];
  excluded: string[];
};

export type Trip = {
  id: string;
  title: string;
  tagline: string | null;
  location: string;
  description: string;
  startDate: string | null; // "2026-12-20T00:00:00.000Z", null = flexible dates
  endDate: string | null;
  duration: string | null;
  groupSize: string | null;
  images: string[]; // the first one is the cover photo
  highlights: string[];
  itinerary: TripDay[];
  prices: TripPrice[];
  currency: string; // of every price: "RWF", "USD", "EUR"…
  seats: number | null; // the most travelers; null = no limit
  seatsLeft?: number | null; // worked out by the server (null = no limit)
  // Discounts (both can add up): early bird until a date, and groups from N travelers
  earlyBirdPercent: number | null;
  earlyBirdUntil: string | null; // "2026-11-30T00:00:00.000Z": the last day
  groupPercent: number | null;
  groupMinTravelers: number | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

// Admin > Trips: each trip with its booking numbers (cancelled bookings do not count)
export type AdminTrip = Trip & {
  bookingCount: number;
  newBookings: number; // not handled yet
  waitlist: number; // people waiting for a seat
  travelers: number;
  seatsLeft: number | null;
};

export type TripInput = Omit<Trip, "id" | "createdAt" | "updatedAt" | "seatsLeft">;

export const TRIP_BOOKING_STATUSES = ["New", "Confirmed", "Cancelled"] as const;
export const TRIP_PAYMENT_STATUSES = ["Unpaid", "Deposit", "Paid", "Refunded"] as const;

// Someone who reserved a trip from its page (Admin > Trips > Bookings)
export type TripBooking = {
  id: string;
  tripId: string;
  customer: string;
  email: string;
  phone: string | null;
  option: string; // the price option's name
  price: number; // per traveler, copied when booking
  unit: string;
  currency: string;
  travelers: number;
  message: string | null;
  status: (typeof TRIP_BOOKING_STATUSES)[number];
  payment: (typeof TRIP_PAYMENT_STATUSES)[number];
  notes: string | null;
  locale: string;
  ticketCode: string | null; // given when the booking is paid
  paidAt: string | null;
  receiptSentAt: string | null; // the ticket + receipt email was sent
  checkedInAt: string | null;
  discountPercent: number; // early bird + group, given when booking
  discountNote: string | null; // "Early bird -10% · Group of 6+ -5%"
  reminderSentAt: string | null; // 7 days before the trip
  reviewRequestAt: string | null; // "How was it?" after the trip
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

// Someone waiting for a seat on a full trip
export type TripWaitlistEntry = {
  id: string;
  tripId: string;
  customer: string;
  email: string;
  phone: string | null;
  travelers: number;
  locale: string;
  notifiedAt: string | null; // "seats are free" was emailed
  createdAt: string;
};

// Admin > Check-in: a scanned trip ticket
export type TripTicket = TripBooking & {
  trip: { id: string; title: string; startDate: string | null; endDate: string | null; location: string; images: string[] };
};

export type TripBookingInput = {
  customer: string;
  email: string;
  phone?: string;
  option: string;
  travelers: number;
  message?: string;
  locale?: string;
};

// A ready answer for the booking conversations (Admin > Settings > Saved replies)
export type SavedReply = { id: string; title: string; text: string };

// Admin > Groups: travelers going on the same trip at the same time (worked out from the bookings)
export type TravelGroupType = "trip" | "departure" | "package" | "destination";

export type GroupMember = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  travelers: number;
  status: string;
  lang: "en" | "fr" | "sw";
  link: string | null; // their booking page (special trips have none)
};

export type GroupMessage = {
  id: string;
  subject: string;
  body: string;
  translated: boolean;
  sentBy: string;
  recipients: number;
  failed: number;
  createdAt: string;
};

export type TravelGroup = {
  key: string; // "trip:<id>", "departure:<id>", "package:<id>:<date>", "destination:<date>:<title>"
  type: TravelGroupType;
  name: string;
  place: string | null;
  startDate: string;
  endDate: string | null;
  members: GroupMember[];
  travelers: number;
  whatsappLink: string | null;
  messageCount: number;
  lastMessageAt: string | null;
  messages?: GroupMessage[]; // one group only
};
