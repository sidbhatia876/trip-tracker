import { useState, useEffect, useMemo, useRef } from "react";
import { supabase, cloudEnabled } from "./supabase.js";
import {
  Plane, BedDouble, Utensils, Ticket, Compass, GraduationCap, Pin, Plus, X, Repeat,
  Pencil, ChevronLeft, ChevronRight, CalendarDays, Map as MapIcon, Wallet, MapPin, Search,
  ExternalLink, Settings as SettingsIcon, Sun, Moon, Globe as GlobeIcon, Layers, Pipette,
} from "lucide-react";

/* ───────────────────────── constants & helpers ───────────────────────── */

// With Supabase configured, trips are saved to the signed-in user's own row in the cloud.
// Without it, they are saved in this browser's localStorage (no accounts, nothing leaves the device).
const IN_CLAUDE = false; // the "Try a Claude lookup" fallbacks only exist inside Claude
const store = {
  async get(k) {
    if (cloudEnabled) {
      const { data, error } = await supabase.from("planner_data").select("data").maybeSingle();
      if (error) { const e = new Error(error.message); e.code = "read_failed"; throw e; }
      if (!data) throw new Error("nothing saved yet");
      return { key: k, value: JSON.stringify(data.data) };
    }
    let v;
    try { v = window.localStorage.getItem(k); } catch (e) { const err = new Error("storage blocked"); err.code = "read_failed"; throw err; }
    if (v == null) throw new Error("nothing saved yet");
    return { key: k, value: v };
  },
  async set(k, v) {
    if (cloudEnabled) {
      const { data: s } = await supabase.auth.getSession();
      const user = s.session && s.session.user;
      if (!user) throw new Error("not signed in");
      const { error } = await supabase.from("planner_data").upsert({ user_id: user.id, data: JSON.parse(v), updated_at: new Date().toISOString() });
      if (error) throw error;
      return { key: k, value: v };
    }
    window.localStorage.setItem(k, v);
    return { key: k, value: v };
  },
};
const KEY = "study-abroad-planner-v1"; // same key as earlier versions, so your plans carry over
const EMPTY = { trips: [], items: [], groups: [], expenses: [], currency: "USD", quarterBudget: "", quarterCurrency: "", fx: null, manualRates: {}, theme: "", calView: "month", hiddenTypes: [] };

const TYPES = {
  flight: { label: "Flight", icon: Plane, color: "#5878A8", ph: "e.g. BCN → LIS" },
  stay: { label: "Stay", icon: BedDouble, color: "#80689F", ph: "Hotel or hostel name" },
  food: { label: "Food", icon: Utensils, color: "#B07A52", ph: "Restaurant name" },
  event: { label: "Concert / event", icon: Ticket, color: "#A9617E", ph: "Concert, match, show…" },
  excursion: { label: "Excursion", icon: Compass, color: "#5E9078", ph: "Tour, hike, museum…" },
  school: { label: "School", icon: GraduationCap, color: "#7E8088", ph: "Class, exam, paper due…" },
  other: { label: "Other", icon: Pin, color: "#9E8A4E", ph: "What is it?" },
};
// miscellaneous purchases (separate from trip bookings)
const EXPENSE_CATS = {
  food: { label: "Food", color: "#B07A52", ph: "Groceries, coffee, takeout…" },
  shopping: { label: "Shopping", color: "#A9617E", ph: "Clothes, souvenirs, gifts…" },
  essentials: { label: "Essentials", color: "#5E9078", ph: "Toiletries, SIM card, laundry…" },
  other: { label: "Other", color: "#9E8A4E", ph: "What did you buy?" },
};
// pastel rainbow, matched to your palette (plus a lilac)
const TRIP_COLORS = ["#FFB3BA", "#FFDFBA", "#FFFFBA", "#BAFFC9", "#BAE1FF", "#DCC6FF"];
const CURRENCY_LIST = [
  ["USD", "US dollar"], ["EUR", "Euro"], ["GBP", "British pound"], ["JPY", "Japanese yen"], ["CHF", "Swiss franc"],
  ["CAD", "Canadian dollar"], ["AUD", "Australian dollar"], ["NZD", "New Zealand dollar"], ["SEK", "Swedish krona"],
  ["NOK", "Norwegian krone"], ["DKK", "Danish krone"], ["ISK", "Icelandic króna"], ["PLN", "Polish złoty"],
  ["CZK", "Czech koruna"], ["HUF", "Hungarian forint"], ["RON", "Romanian leu"], ["BGN", "Bulgarian lev"],
  ["TRY", "Turkish lira"], ["MXN", "Mexican peso"], ["BRL", "Brazilian real"], ["INR", "Indian rupee"],
  ["CNY", "Chinese yuan"], ["HKD", "Hong Kong dollar"], ["SGD", "Singapore dollar"], ["KRW", "South Korean won"],
  ["THB", "Thai baht"], ["ZAR", "South African rand"], ["AED", "UAE dirham"], ["ILS", "Israeli shekel"],
];
const SYMBOL_TO_CODE = { "$": "USD", "€": "EUR", "£": "GBP", "¥": "JPY", "CHF ": "CHF", "kr ": "SEK" };
const normCur = (c) => (/^[A-Z]{3}$/.test(c || "") ? c : SYMBOL_TO_CODE[c] || "USD");
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DOW1 = ["S", "M", "T", "W", "T", "F", "S"];
const VIEWS = [["day", "Day"], ["week", "Week"], ["month", "Month"], ["year", "Year"]];
const HOUR = 52;

const pad = (n) => String(n).padStart(2, "0");
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromISO = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = fromISO(s); d.setDate(d.getDate() + n); return toISO(d); };
const diffDays = (a, b) => Math.round((fromISO(b) - fromISO(a)) / 86400000);
const todayISO = () => toISO(new Date());
const fmtDate = (s, o) => fromISO(s).toLocaleDateString(undefined, o || { weekday: "short", month: "short", day: "numeric" });
const fmtTime = (t) => {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}${m ? ":" + pad(m) : ""}${h >= 12 ? "pm" : "am"}`;
};
const mins = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const uid = () => Math.random().toString(36).slice(2, 10);
const money = (code, n) => {
  try {
    const v = Number(n) || 0;
    return new Intl.NumberFormat(undefined, { style: "currency", currency: code || "USD", minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }).format(v);
  } catch (e) { return `${code} ${Number(n) || 0}`; }
};

/* currency conversion: every amount keeps its own currency; totals are converted to the main one */
const rateFromFx = (fx, from, to) => {
  if (from === to) return 1;
  const r = fx && fx.rates;
  if (!r) return null;
  const rf = from === fx.base ? 1 : r[from];
  const rt = to === fx.base ? 1 : r[to];
  return rf && rt ? rt / rf : null;
};
const CONV_MISSING = new Set();
const makeConv = (main, fx, manual) => (amount, from) => {
  const f = from || main;
  if (!amount) return 0;
  if (f === main) return amount;
  const m = manual ? Number(manual[f]) : 0;
  if (m > 0) return amount * m;
  const k = rateFromFx(fx, f, main);
  if (k) return amount * k;
  CONV_MISSING.add(f);
  return amount;
};
let CONV = (a) => a; // reassigned on every App render, before any child renders
const budgetOf = (o) => CONV(Number(o.budget) || 0, o.budgetCurrency);
const expenseAmount = (e) => CONV(Number(e.amount) || 0, e.currency);
const miscOfTrips = (d, ids) => (d.expenses || []).filter((e) => ids.includes(e.tripId)).reduce((a, e) => a + expenseAmount(e), 0);
const usedCurrencies = (d) => [...new Set([
  ...d.items.filter((i) => Number(i.cost) > 0).map((i) => i.currency || d.currency),
  ...(d.expenses || []).filter((e) => Number(e.amount) > 0).map((e) => e.currency || d.currency),
  ...d.trips.filter((t) => Number(t.budget) > 0).map((t) => t.budgetCurrency || d.currency),
  ...(d.groups || []).filter((g) => Number(g.budget) > 0).map((g) => g.budgetCurrency || d.currency),
  ...(Number(d.quarterBudget) > 0 ? [d.quarterCurrency || d.currency] : []),
])].sort();

async function fetchRates(base) {
  const tries = [
    async () => {
      const r = await fetch(`https://api.frankfurter.dev/v1/latest?base=${base}`);
      if (!r.ok) throw new Error("x");
      const j = await r.json();
      return { base: j.base || base, date: j.date, rates: j.rates, source: "European Central Bank, via Frankfurter" };
    },
    async () => {
      const r = await fetch(`https://open.er-api.com/v6/latest/${base}`);
      if (!r.ok) throw new Error("x");
      const j = await r.json();
      if (j.result !== "success") throw new Error("x");
      return { base: j.base_code, date: new Date(j.time_last_update_unix * 1000).toISOString().slice(0, 10), rates: j.rates, source: "open.er-api.com" };
    },
  ];
  for (const t of tries) {
    try {
      const res = await t();
      if (res.rates && Object.keys(res.rates).length) return { ...res, fetchedAt: Date.now() };
    } catch (e) { /* try the next source */ }
  }
  throw new Error("rates unavailable");
}

async function fetchRatesClaude(base, codes) {
  const list = codes.length ? codes : ["USD", "EUR", "GBP"].filter((c) => c !== base);
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: 1000,
      tools: [{ type: "web_search_20250305", name: "web_search" }],
      system: "You look up current foreign exchange rates using web search. Reply with ONLY a JSON object, no markdown and no prose, shaped like {\"date\":\"YYYY-MM-DD\",\"rates\":{\"EUR\":0.92}} where each rate is how many units of that currency equal 1 unit of the base currency.",
      messages: [{ role: "user", content: `Base currency: ${base}. Currencies needed: ${list.join(", ")}. Use today's mid-market rates.` }],
    }),
  });
  const d = await r.json();
  const text = (d.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  const m = text.match(/\{[\s\S]*\}/);
  const j = m ? JSON.parse(m[0]) : null;
  const rates = {};
  Object.entries((j && j.rates) || {}).forEach(([k, v]) => { if (Number(v) > 0) rates[k.toUpperCase()] = Number(v); });
  if (!Object.keys(rates).length) throw new Error("no rates");
  return { base, date: (j.date || new Date().toISOString().slice(0, 10)), rates, source: "web search via Claude", fetchedAt: Date.now() };
}
const costOf = (i) => CONV(Number(i.cost) || 0, i.currency);
const sumBy = (items, status) => items.filter((i) => i.status === status).reduce((a, i) => a + costOf(i), 0);

/* recurrence: a repeating item is a series of single-day occurrences */
const isRec = (i) => !!i.repeat && i.repeat !== "none";
const itemEnd = (i) => (!isRec(i) && i.endDate && i.endDate >= i.date ? i.endDate : i.date);
const lastDate = (i) => (isRec(i) ? i.until || "9999-12-31" : itemEnd(i));
const occursOn = (i, iso) => {
  if (!i.date || iso < i.date) return false;
  if (!isRec(i)) return iso <= itemEnd(i);
  if (i.until && iso > i.until) return false;
  if ((i.skip || []).includes(iso)) return false;
  if (i.repeat === "daily") return true;
  if (i.repeat === "weekly") {
    const days = i.repeatDays && i.repeatDays.length ? i.repeatDays : [fromISO(i.date).getDay()];
    return days.includes(fromISO(iso).getDay());
  }
  if (i.repeat === "monthly") {
    const s = fromISO(i.date), d = fromISO(iso);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    return d.getDate() === Math.min(s.getDate(), last);
  }
  return false;
};
const repeatLabel = (i) => {
  const days = i.repeatDays && i.repeatDays.length ? i.repeatDays : [fromISO(i.date).getDay()];
  const s = i.repeat === "daily" ? "Every day" : i.repeat === "monthly" ? "Every month"
    : "Every " + [...days].sort().map((d) => DOW[d]).join(", ");
  return i.until ? `${s} until ${fmtDate(i.until, { month: "short", day: "numeric" })}` : s;
};
const multiTag = (item, iso) => {
  const end = itemEnd(item);
  if (isRec(item) || end <= item.date) return "";
  if (item.type === "stay") return iso === item.date ? "Check-in" : iso === end ? "Check-out" : "Staying";
  return `Day ${diffDays(item.date, iso) + 1} of ${diffDays(item.date, end) + 1}`;
};

const byTime = (a, b) => (a.time || "").localeCompare(b.time || "") || a.title.localeCompare(b.title);
const itemsOnDate = (items, iso) => items.filter((i) => occursOn(i, iso)).sort(byTime);
const tripStatus = (t, today) => {
  if (today < t.start) { const n = diffDays(today, t.start); return n === 1 ? "Tomorrow" : `In ${n} days`; }
  return today <= t.end ? "Happening now" : "Done";
};
const blankItem = (o = {}) => ({
  type: "flight", title: "", tripId: "", date: "", endDate: "", time: "", endTime: "",
  location: "", lat: "", lon: "", confirmation: "", cost: "", status: "booked", notes: "",
  groupId: "", repeat: "none", repeatDays: [], until: "", skip: [], ...o,
});
const mapsUrl = (loc, lat, lon) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(lat && lon ? `${lat},${lon}` : loc)}`;

/* trips can have several places; older trips only have a text destination */
const tripLocs = (t) => (t.locations && t.locations.length ? t.locations : t.destination ? [{ name: t.destination, lat: "", lon: "" }] : []);
const tripWhere = (t) => {
  const l = tripLocs(t);
  if (!l.length) return "";
  if (l.length === 1) { const p = l[0].name.split(", "); return p.length > 1 ? `${p[0]}, ${p[p.length - 1]}` : p[0]; }
  return l.map((x) => x.name.split(", ")[0]).join(", ");
};
const bandBg = (color) => `color-mix(in srgb, ${color} var(--band), transparent)`;

function sampleData(cur = "USD") {
  let start = addDays(todayISO(), 7);
  while (fromISO(start).getDay() !== 5) start = addDays(start, 1);
  const end = addDays(start, 2);
  const tripId = uid();
  const mk = (o) => ({ id: uid(), ...blankItem({ tripId, currency: cur }), ...o });
  return {
    trip: {
      id: tripId, name: "Lisbon weekend", destination: "Lisbon", start, end, budget: 450, budgetCurrency: cur, color: TRIP_COLORS[0],
      locations: [{ name: "Lisbon, Portugal", lat: "", lon: "" }],
    },
    items: [
      mk({ type: "flight", title: "LHR → LIS", date: start, time: "07:10", endTime: "09:55", confirmation: "TAP4F2K", cost: 64 }),
      mk({ type: "stay", title: "Alfama Guesthouse", date: start, endDate: end, time: "15:00", endTime: "11:00", location: "Alfama, Lisbon", confirmation: "BK-88213", cost: 140 }),
      mk({ type: "food", title: "Dinner at Taberna da Rua", date: start, time: "20:30", endTime: "22:00", location: "Chiado, Lisbon", notes: "Table for 2" }),
      mk({ type: "excursion", title: "Sintra day trip", date: addDays(start, 1), time: "09:00", endTime: "17:00", location: "Rossio station, Lisbon", cost: 35 }),
      mk({ type: "event", title: "Fado night", date: addDays(start, 1), time: "21:00", endTime: "23:00", cost: 25, status: "idea" }),
      mk({ type: "flight", title: "LIS → LHR", date: end, time: "19:30", endTime: "21:55", confirmation: "TAP9Q1M", cost: 58 }),
      mk({ type: "food", title: "Pastéis de Belém", location: "Belém, Lisbon", status: "idea" }),
    ],
  };
}

/* ───────────────────────── geography (for the globe) ───────────────────────── */

const D2R = Math.PI / 180;
const normName = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// well-known cities, so the globe can pin a place even without a map lookup
const GAZ = {};
`Lisbon:38.72,-9.14|Porto:41.15,-8.61|Madrid:40.42,-3.70|Barcelona:41.39,2.17|Seville:37.39,-5.98|Valencia:39.47,-0.38|Granada:37.18,-3.60|Malaga:36.72,-4.42|Bilbao:43.26,-2.93|San Sebastian:43.32,-1.98|Palma:39.57,2.65|Ibiza:38.91,1.43|Paris:48.86,2.35|Lyon:45.76,4.84|Nice:43.70,7.27|Marseille:43.30,5.37|Bordeaux:44.84,-0.58|Toulouse:43.60,1.44|Strasbourg:48.57,7.75|Rome:41.90,12.50|Florence:43.77,11.26|Venice:45.44,12.32|Milan:45.46,9.19|Naples:40.85,14.27|Bologna:44.49,11.34|Turin:45.07,7.69|Cinque Terre:44.12,9.71|Amsterdam:52.37,4.90|Brussels:50.85,4.35|Bruges:51.21,3.22|Berlin:52.52,13.40|Munich:48.14,11.58|Hamburg:53.55,9.99|Frankfurt:50.11,8.68|Cologne:50.94,6.96|Dresden:51.05,13.74|Leipzig:51.34,12.37|Prague:50.08,14.44|Vienna:48.21,16.37|Salzburg:47.80,13.04|Innsbruck:47.26,11.39|Budapest:47.50,19.04|Krakow:50.06,19.94|Warsaw:52.23,21.01|Copenhagen:55.68,12.57|Stockholm:59.33,18.07|Gothenburg:57.71,11.97|Oslo:59.91,10.75|Bergen:60.39,5.32|Tromso:69.65,18.96|Helsinki:60.17,24.94|Reykjavik:64.15,-21.94|Dublin:53.35,-6.26|Galway:53.27,-9.05|Edinburgh:55.95,-3.19|Glasgow:55.86,-4.25|London:51.51,-0.13|Manchester:53.48,-2.24|Oxford:51.75,-1.26|Cambridge:52.21,0.12|Bath:51.38,-2.36|Brighton:50.82,-0.14|Athens:37.98,23.73|Santorini:36.39,25.46|Istanbul:41.01,28.98|Zurich:47.38,8.54|Geneva:46.20,6.14|Lucerne:47.05,8.31|Interlaken:46.69,7.86|Dubrovnik:42.65,18.09|Split:43.51,16.44|Kotor:42.42,18.77|Zagreb:45.81,15.98|Ljubljana:46.06,14.51|Sarajevo:43.86,18.41|Tirana:41.33,19.82|Bucharest:44.43,26.10|Sofia:42.70,23.32|Belgrade:44.79,20.45|Valletta:35.90,14.51|Tallinn:59.44,24.75|Riga:56.95,24.11|Vilnius:54.69,25.28|Marrakech:31.63,-8.01|Fes:34.03,-5.00|Tangier:35.77,-5.80|Cairo:30.04,31.24|Nairobi:-1.29,36.82|Cape Town:-33.92,18.42|Jerusalem:31.77,35.21|Tel Aviv:32.09,34.78|Petra:30.33,35.44|Dubai:25.20,55.27|Mumbai:19.08,72.88|Delhi:28.61,77.21|Bangkok:13.76,100.50|Chiang Mai:18.79,98.98|Hanoi:21.03,105.85|Ho Chi Minh:10.82,106.63|Singapore:1.35,103.82|Kuala Lumpur:3.14,101.69|Hong Kong:22.32,114.17|Taipei:25.03,121.57|Shanghai:31.23,121.47|Beijing:39.90,116.41|Seoul:37.57,126.98|Tokyo:35.68,139.69|Kyoto:35.01,135.77|Osaka:34.69,135.50|Sydney:-33.87,151.21|Melbourne:-37.81,144.96|Auckland:-36.85,174.76|New York:40.71,-74.01|Boston:42.36,-71.06|Chicago:41.88,-87.63|Los Angeles:34.05,-118.24|San Francisco:37.77,-122.42|Toronto:43.65,-79.38|Mexico City:19.43,-99.13|Buenos Aires:-34.60,-58.38|Rio de Janeiro:-22.91,-43.17|Santiago:-33.45,-70.67|Lima:-12.05,-77.04|Cusco:-13.53,-71.97|Lisboa:38.72,-9.14|Roma:41.90,12.50|Praha:50.08,14.44|Wien:48.21,16.37|Firenze:43.77,11.26|Venezia:45.44,12.32|Milano:45.46,9.19|Napoli:40.85,14.27|Munchen:48.14,11.58|Koln:50.94,6.96|Sevilla:37.39,-5.98|Bruxelles:50.85,4.35|Kobenhavn:55.68,12.57|Athina:37.98,23.73`
  .split("|").forEach((e) => { const [n, c] = e.split(":"); const [la, lo] = c.split(",").map(Number); GAZ[normName(n)] = [la, lo]; });
const GAZ_KEYS = Object.keys(GAZ);

const gazetteer = (name) => {
  const segs = name.split(",").map(normName);
  for (const s of segs) if (GAZ[s]) return GAZ[s];
  const first = segs[0] || "";
  for (const k of GAZ_KEYS) if (new RegExp(`\\b${k}\\b`).test(first)) return GAZ[k];
  return null;
};
const coordsFor = (l) => {
  if (!l) return null;
  const la = parseFloat(l.lat), lo = parseFloat(l.lon);
  if (!isNaN(la) && !isNaN(lo)) return [la, lo];
  return gazetteer(l.name || "");
};

/* Hand-drawn, coarse continent outlines [lon, lat]. They only need to be good enough to make a dotted globe. */
const P = (...n) => { const o = []; for (let i = 0; i < n.length; i += 2) o.push([n[i], n[i + 1]]); return o; };
const LAND_RAW = [
  // North America
  P(-168,65.5, -162,70, -156,71.3, -141,69.7, -128,70.2, -115,68.5, -105,68.5, -95,68, -90,69, -84,69.7, -77,64, -73,62, -69,60.5, -65,60.3, -61.5,56.5, -58,54, -56,52, -60,50, -60.5,47, -60,45.8, -63.5,44.6, -66,43.7, -67,44.8, -70,43.7, -70.6,41.8, -72,41.2, -74,40.5, -75.5,38.4, -76,37, -75.6,35.3, -78,33.8, -80.8,32, -81.3,30, -80,27, -80.4,25.2, -81.2,25.2, -82.7,27.8, -83.2,29.5, -85,29.7, -88,30.3, -89.5,29, -91.5,29.5, -93.8,29.7, -95.5,28.8, -97.3,27, -97.2,25, -97.8,22, -97.3,20, -96.2,19, -94.7,18.2, -92,18.6, -90.5,20, -88,21.5, -87,21, -87.5,18.5, -88.2,16, -86,15.9, -83.3,15, -83.7,11.5, -83.5,10.5, -82.2,9, -80,9.3, -77.5,8.7, -78.2,7.5, -80.5,7.3, -82.8,8.2, -85.7,9.8, -87.5,13, -91,13.9, -94,16, -96.5,15.7, -100,16.8, -102,18, -105.5,20, -105.5,22.5, -108.5,25.3, -110.5,27.7, -112.8,30.5, -114.8,31.8, -114.7,30.5, -112.8,27.5, -111,25, -109.5,23, -110.3,23.8, -112,24.5, -114.5,27.7, -115,29.8, -116.5,31, -117.2,32.6, -118.4,34, -120.6,34.5, -122.5,37.5, -123.8,39.5, -124.3,42, -124,46, -124.7,48.3, -127,50.5, -130.5,54.5, -133,57, -137,58.5, -141,60, -146,60.7, -150,59.5, -152,58.5, -155,57.5, -160,55.5, -164,54.7, -162,57.5, -165,60.5, -166,62, -161,64.5),
  // South America
  P(-77.3,8.8, -75.5,10.8, -74,11.2, -72,12, -71.5,11, -70,12.2, -68,10.7, -64,10.6, -62,10.7, -60,8.5, -57,6, -54,5.7, -51.5,4.2, -50,1.5, -50,-0.5, -48.5,-1, -44.5,-2.5, -41,-2.9, -38,-4, -35,-5.5, -34.8,-8, -37,-11, -39,-14, -39,-18, -41,-22, -44.5,-23.3, -48,-25.5, -48.7,-28, -50.5,-31, -52.5,-33.7, -55,-35, -57,-34.5, -58.5,-34.5, -57.5,-36.5, -57,-38, -62,-39, -62.3,-40.8, -65,-41, -64.5,-43, -66.5,-45.5, -67.5,-46.5, -66,-48, -69,-51.5, -68.5,-53, -68,-54.8, -71,-54.5, -74,-52.5, -75.5,-49, -75.2,-46, -73.7,-43, -73.5,-39, -73.5,-37, -72,-33, -71.5,-30, -70.8,-25, -70.3,-18.5, -71.5,-17.2, -75,-15, -76.3,-13.5, -78.5,-10, -81,-6, -81.2,-4.5, -80.8,-2, -80,0.5, -79,1.7, -77.5,4, -77.4,7),
  // Africa
  P(-5.9,35.8, -2,35.1, 0,35.9, 3,36.8, 6,37, 8.6,36.9, 10.2,37.3, 11,36.9, 10.6,36.4, 10.8,34.7, 10.1,33.9, 11.2,33.2, 13,32.9, 15.2,32.3, 16.6,31.2, 18.5,30.5, 19.9,30.3, 20.1,32.1, 22,32.9, 22.6,32.8, 25.2,31.6, 27.3,31.3, 29.9,31.2, 31,31.6, 32.3,31.3, 32.6,30, 33.3,28.5, 34.2,26.5, 35.5,24, 36.9,22, 37.3,20, 37.4,18.6, 38.6,17.3, 39.5,15.5, 41.2,14, 42.7,12.5, 43.2,11.7, 44.5,10.4, 46,10.7, 48,11.2, 51.2,11.8, 51,10.4, 50.8,9, 49.8,7, 48.2,4.8, 46,2.3, 44,0.5, 42.7,-0.7, 41.5,-1.8, 40.6,-2.5, 39.4,-4.5, 39.1,-6.3, 39.5,-8, 39.8,-10.2, 40.5,-11, 40.6,-14, 40.4,-16, 37,-17.8, 34.9,-19.8, 35.5,-22, 35.4,-23.9, 32.9,-25.9, 32.8,-28, 31.5,-29.5, 30,-31.3, 28.5,-32.7, 27,-33.5, 25.6,-34, 23.5,-34, 21,-34.4, 20,-34.8, 19,-34.4, 18.4,-34.1, 18.3,-33, 17.8,-32, 17,-30, 16.5,-28.6, 15.2,-26.8, 14.5,-23, 13.5,-20, 12,-17.2, 11.8,-15.5, 13.3,-12.5, 13.8,-10, 13.2,-8.4, 12.3,-6, 12,-5, 11.3,-4, 9.5,-1, 9,0.2, 9.6,2.8, 9.8,4, 8.5,4.6, 7,4.4, 5.8,4.5, 4.4,6.2, 3.3,6.4, 1.5,6.2, -0.5,5.5, -2,4.8, -4,5.2, -6,4.7, -7.7,4.4, -9.5,5.5, -11.4,6.9, -13.2,8.5, -14.6,10.6, -15.9,11.8, -16.8,13.3, -17.5,14.7, -16.5,16.2, -16.3,18.5, -16.9,21, -16,23.7, -14.8,25.5, -13.2,27.7, -11,28.4, -9.7,30.4, -9.8,31.5, -8.5,33.2, -7.6,33.6, -6.8,34.1, -6,35.2),
  // Eurasia
  P(-5.4,36.1, -2.2,36.7, -0.6,37.6, 0.2,38.7, 0.8,40.7, 2.2,41.4, 3.2,41.9, 3.1,43.2, 4.5,43.4, 5.4,43.2, 7.4,43.7, 8.8,44.4, 9.8,44.1, 10.3,43.5, 10.8,42.5, 11.9,42, 12.3,41.7, 13.5,41.2, 14.3,40.8, 15.3,40.2, 15.8,39.8, 16.1,38.9, 15.8,38.2, 15.65,37.95, 16.4,38.4, 17.2,39, 16.6,39.7, 17.1,40.5, 18.4,40.1, 17.9,40.65, 16.9,41.1, 16,41.9, 14.7,42.1, 14.2,42.4, 13.6,43.5, 12.5,44.2, 12.3,45, 13,45.5, 13.7,45.7, 13.9,44.8, 14.5,45.3, 15.2,44.3, 16.4,43.5, 17.6,42.9, 18.5,42.4, 19.3,41.9, 19.4,41.3, 19.6,40.2, 20.2,39.5, 20.7,38.6, 21.1,38.3, 21.4,37.3, 21.6,36.8, 22.4,36.4, 23.2,36.45, 22.8,37, 23.1,37.8, 24,37.65, 24,38.3, 23.1,39.2, 22.6,40.3, 22.9,40.6, 23.6,40, 24.4,40.9, 25.8,40.9, 26.2,40.05, 26.6,39.9, 26.2,39.3, 26.7,38.3, 27.2,38.2, 26.9,37.6, 27.4,37, 28.3,36.7, 29.2,36.3, 30.5,36.6, 31.6,36.8, 32.8,36, 34.6,36.8, 36.1,36.6, 35.9,35.5, 35.8,34.5, 35.1,33.1, 34.9,32, 34.3,31.3, 34.9,29.5, 35.6,27.6, 36.8,25.5, 38.3,24, 39.1,21.5, 40.5,18.5, 42.5,16, 43.1,13.5, 43.5,12.7, 45,12.8, 47,13.4, 49,14.5, 52,15.6, 54,17, 57,18.5, 58.7,20.5, 59.8,22.5, 58.6,23.7, 56.9,24.4, 56.4,24.9, 56.3,26.2, 55.6,25.4, 54.5,24.4, 53,24.1, 51.6,24.3, 51.4,25.6, 50.2,26.2, 49.5,27.1, 48.6,28.5, 48,29.9, 49.2,30.3, 50.2,30, 51.2,28.3, 52.5,27.5, 54.3,26.6, 56.2,27, 57.1,25.9, 58.5,25.5, 61.6,25.2, 63.5,25.3, 66.4,25.4, 66.9,24.8, 68.2,23.6, 68.9,22.3, 69.6,21.6, 71,20.7, 72.5,22.3, 72.7,21.1, 72.8,19, 73.3,16.5, 74.1,14.8, 74.8,12.9, 75.9,11.2, 76.3,9.9, 77.5,8.1, 78.2,8.9, 79.2,9.3, 79.8,10.3, 80.2,12.8, 80.2,15.5, 81.3,16.3, 82.3,16.7, 83.5,17.7, 85,19.3, 86.5,20.3, 87,21.5, 88.2,21.7, 90,22.1, 91.5,22.5, 92,21.3, 92.8,20, 94.2,18.5, 94.3,16.2, 95,15.8, 96.2,16.5, 97.5,16.5, 97.7,15.3, 98.3,13.6, 98.6,12.2, 98.4,10.5, 98.3,8.2, 99.1,6.7, 100.2,6.5, 100.4,5.5, 100.4,4.2, 101.3,2.8, 102.3,2, 103.5,1.35, 104.3,1.4, 104.2,2.5, 103.4,4.5, 103.1,5.5, 102.2,6.2, 100.6,7.2, 100,8.7, 99.3,9.2, 99.2,10.5, 99.8,11.8, 100,12.5, 100.1,13.3, 100.6,13.5, 101.2,12.7, 102.3,12.2, 102.9,11.7, 103.5,10.6, 104.8,10.4, 104.8,8.7, 106.5,9.6, 107.2,10.4, 108.5,11, 109.2,12.2, 109.3,13.8, 108.9,15.2, 108.2,16.1, 107.5,16.5, 106.5,17.9, 105.8,19, 106.8,20.8, 108,21.5, 109.6,21.4, 110.4,20.3, 110.2,21.5, 111.5,21.5, 113.5,22.2, 114.3,22.3, 116.5,22.9, 118,24.5, 119.6,25.7, 120.2,27, 121.5,28.3, 121.9,30, 121.9,31.1, 121,32.6, 120.3,34, 119.2,35, 120.4,36.1, 122.5,37.2, 121,37.7, 119.2,37.2, 118.8,37.8, 117.7,38.9, 118.5,39.2, 119.5,39.9, 121.1,40.9, 122.2,40.6, 121.5,39.1, 121.7,38.9, 122.5,39.5, 124.3,39.9, 125.2,39.6, 125,38.6, 126.6,37.5, 126.6,36.5, 126.4,34.8, 127.4,34.6, 128.6,34.9, 129.3,35.5, 129.4,37, 128.5,38.4, 127.6,39.7, 128.7,40.7, 129.8,41, 130.7,42.3, 131.4,42.9, 132.5,43.3, 133.8,42.8, 135.5,43.8, 137.5,46, 138.5,47, 140.4,48.5, 141.3,50.5, 140.6,52, 141,53.2, 139,54, 136,54.6, 137,56, 142,58.7, 145,59.3, 150,59.5, 154,59.2, 156,60.8, 163.5,61.7, 161,60, 157.5,57.8, 156,55, 156.2,52.5, 156.8,51, 158.5,52, 160,54, 162,56, 163.2,58, 165.5,59.8, 170,60.2, 173,61.8, 177,62.5, 180,63.2, 184,64.5, 187,64.8, 190,65.8, 188.5,67.5, 184,69.2, 180,68.9, 176,69.7, 170,69.6, 165,69.5, 160,69.4, 154,70.8, 150,71.5, 144,72.5, 140,72.5, 135,71.6, 130,70.9, 129,72.5, 127,73.5, 123,73.7, 113,73.7, 110,76.8, 105,77.7, 101,76.8, 98,76.3, 94,75.5, 88,75.2, 82,73.5, 80,72.6, 75,72.3, 72,71.2, 71,73.5, 70,72.8, 68.5,71.5, 66,69.5, 68,68.2, 66,67.5, 63,69, 60,69.5, 56,68.5, 53,68.7, 48,68, 44,68.5, 41,67.5, 37,69, 33,69.5, 30,70, 26,71, 23,70.6, 20,70, 18,69.7, 16,68.5, 14.5,67.5, 13,66, 12,64.8, 10,63.7, 8,63, 6,62.4, 5,61, 4.8,60, 5.3,59, 6,58.3, 7.5,58, 8,58.1, 10.4,57.6, 9.5,57.2, 8.2,56.9, 8.1,56, 8.2,55.3, 8.7,54.9, 8.8,54, 8.5,53.6, 7.5,53.7, 6.9,53.4, 5.5,53.3, 4.8,52.9, 4.5,52.3, 3.9,51.6, 3.3,51.4, 2.5,51.1, 1.8,50.9, 1.6,50.2, 0.7,49.9, 0,49.5, -1.3,49.7, -1.9,49.7, -1.5,48.7, -2.8,48.7, -3.6,48.8, -4.8,48.5, -4.4,47.9, -3,47.7, -2.2,47.2, -1.9,46.7, -1.2,46.2, -1.2,45.5, -1.25,44.6, -1.5,43.5, -2.5,43.4, -4.5,43.4, -6,43.6, -7.6,43.7, -8.6,44, -9.3,43, -8.9,42.1, -8.9,41.2, -8.7,40, -9.4,38.8, -8.8,38.5, -8.9,37.5, -8.9,37, -7.4,37.2, -6.3,36.8, -5.9,36.1),
  // Sinai
  P(32.4,31.2, 34.3,31.3, 34.9,29.5, 34.3,27.8, 33.5,28, 32.6,30),
  // Madagascar
  P(49.3,-12.2, 50.4,-15.4, 49.5,-18, 48,-22.5, 47,-25, 45,-25.5, 43.7,-23, 43.3,-21.5, 44.3,-19.5, 44,-17, 46,-15.7, 47.5,-14.5, 48.5,-13.2),
  // British Isles, Iceland, Greenland and Arctic islands
  P(-5.7,50.1, -3,50.6, 1.4,51.2, 1.7,52.7, 0.3,53, -0.3,54.3, -1.5,55.5, -2,56, -2.2,57.5, -3.5,57.7, -4,58.6, -5,58.6, -6,57.5, -5.6,56, -5,55, -3,54.8, -3.3,53.4, -4.6,53.2, -4.2,52.3, -5.2,51.7, -3,51.3, -4.5,50.4),
  P(-6,52.2, -6,54, -5.5,54.5, -7.5,55.3, -8.5,54.5, -10,54, -10,52, -9,51.5, -7,52),
  P(-24,65.5, -22,66.4, -18,66.2, -14.5,66, -13.5,65, -16,63.8, -20,63.4, -22.5,63.8, -24,64.8),
  P(-73,78.5, -62,82, -40,83.4, -20,82, -18,77, -20,74, -22,70.5, -26,68, -32,67, -40,65, -43,60, -48,61, -52,64.5, -54,67.5, -55,70.5, -58,75, -66,76.5),
  P(-80,73.5, -72,72, -66,69, -62,66.5, -65,63, -72,63.7, -78,64.5, -74,67.5, -79,70),
  P(-118,70.5, -112,72.5, -102,72.5, -101,69.5, -110,68.5),
  P(-90,76.5, -76,78.5, -62,82, -78,83, -92,81.5),
  P(-59.3,47.6, -56,51.5, -53.5,49.5, -52.7,47.5, -55.5,46.8),
  P(11,78.5, 16,80, 26,80, 22,77.5, 16,76.8),
  P(52,71, 55,73.5, 60,75.5, 68,76.8, 62,74.5, 57,72, 55,70.8),
  P(142,46, 143.5,49, 143,52, 142.7,54.3, 142,52, 142.2,49, 141.9,46.5),
  // East Asia islands
  P(130.9,34, 132,35.5, 135,35.7, 136.8,37.2, 138.8,37.5, 140,39.5, 141.5,41.2, 141.7,39, 141,37, 140.9,35.8, 139.8,35, 138.5,34.6, 136.8,34.5, 135.2,33.5, 135.2,34.5, 133,34.3, 131,33.9),
  P(140,41.5, 140.3,43.3, 141.5,45.4, 143,44.3, 145.5,43.5, 143.3,42, 141.3,42.5),
  P(129.8,33.2, 131,33.8, 131.9,33.1, 131.3,31.4, 130.2,31.2, 129.6,32.5),
  P(132.5,33.9, 134.5,34.2, 134.6,33.4, 133,32.8, 132.5,33),
  P(120.1,23.1, 121.5,25.1, 122,25, 121.5,22, 120.7,22),
  P(108.7,19.2, 110.4,20.1, 111,19.6, 109.7,18.2),
  P(79.8,9.8, 81.8,7.5, 81.2,6, 80,6, 79.8,7.5),
  // Southeast Asia & Oceania
  P(120.4,18.5, 122.3,18.4, 121.7,16, 124.2,13.1, 121.5,13.6, 120.6,14.4, 119.9,16),
  P(122,7, 123.5,8.7, 126.3,9.2, 126.5,6.5, 125.5,5.7, 124,6.5),
  P(95.3,5.6, 97.5,5.2, 100.4,2.5, 103.7,-1, 106,-3, 105.8,-5.8, 104.4,-5.8, 102,-4, 100,-1.5, 98.5,1.5, 95.8,3.5),
  P(105.2,-6.8, 106.7,-6, 110,-6.6, 112.7,-6.9, 114.5,-7.8, 114.2,-8.7, 110,-8.2, 106.5,-7.4),
  P(109,1.8, 111,1.5, 113.5,3.2, 115.5,5, 117.2,6.8, 119.2,5.4, 117.8,3.5, 118,1, 117.5,-1, 116.5,-3.5, 114.5,-4, 111.5,-3.3, 110.2,-2.8, 109.2,-0.5),
  P(119.3,-0.3, 120.5,1.2, 124.8,1.6, 121.5,0.4, 123.2,-1, 121.5,-1.5, 122.5,-4.8, 121.5,-4.4, 120.4,-5.5, 119.5,-5.5, 119.2,-3.5),
  P(131,-0.8, 134,-0.9, 138,-1.7, 141,-2.7, 145,-4.8, 147.5,-6.2, 147.5,-8.2, 150.5,-10.5, 147,-10, 143.8,-8, 141,-9.1, 138,-8.3, 137.5,-5.2, 134,-4.4, 132.5,-3.2, 131.5,-2.5),
  P(113.5,-22, 114,-26, 115,-34, 118,-35, 123,-34, 126,-32.3, 131,-31.5, 134,-32.5, 135.5,-34.8, 138,-35, 139.5,-36, 140.5,-38, 144,-38.5, 146.5,-39, 150,-37.5, 151.3,-34, 153,-31, 153.5,-28, 153,-25, 150,-22.5, 148.5,-20, 146,-18.5, 145.3,-15, 143.5,-14, 142.5,-10.7, 141.5,-13, 141.5,-16, 139.5,-17.5, 136.8,-15.8, 135.5,-14.7, 136.8,-12.2, 132.5,-11.5, 130.5,-12.3, 129.5,-15, 127,-14, 125,-15, 122.5,-17.5, 121,-19.5, 118.5,-20.3, 116,-21),
  P(144.7,-40.8, 148.3,-40.9, 148,-43, 146,-43.6, 145,-42),
  P(172.7,-34.4, 174.8,-36.5, 178.5,-37.7, 177,-39.5, 175.2,-41.6, 174.6,-39.5, 173.8,-39.2, 174.5,-37.5),
  P(172.7,-40.5, 174.3,-41.7, 173,-43.8, 171,-45.3, 169,-46.6, 166.5,-46, 168,-44, 171.5,-41.5),
  // Caribbean & Mediterranean islands
  P(-84.9,21.9, -82.3,23.1, -79.5,22.8, -77,21.6, -74.2,20.2, -77.7,19.9, -79.5,21.5, -82,22.2),
  P(-74.4,18.4, -72.8,19.9, -69.9,19.8, -68.4,18.6, -70.2,18.2, -71.8,17.8),
  P(12.4,37.9, 15.6,38.3, 15.1,36.7, 12.6,37.5),
  P(8.2,41, 9.7,41.1, 9.6,39.2, 8.4,39),
  P(8.6,42.4, 9.5,43, 9.5,41.5, 8.8,41.6),
  P(23.5,35.5, 26.3,35.3, 24.5,34.9, 23.5,35.2),
  P(32.3,35.1, 34.5,35.6, 33.8,34.9, 32.6,34.7),
].map((pts) => {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { pts, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
});
// seas and bays that sit inside the big outlines
const WATER = [
  P(-95,59, -94,62, -90,64, -86,66, -82,64.5, -78,62.5, -78,59, -77,56, -79,52, -82,52.8, -86,55, -92,57),
  P(-69,48.2, -64.5,49.3, -61,49.5, -59,48, -61.5,46, -64,46.8, -65,48.5),
  P(10.3,57.3, 12.3,57.2, 12.9,55.6, 14.2,55.3, 16.4,56.4, 16.7,57.9, 17.4,58.9, 18.8,59.6, 17.2,60.7, 17.5,62.3, 19.5,63.9, 21.8,65.4, 24,65.9, 25.3,65.1, 24.4,64, 21.6,63, 21.4,61.5, 22,60.4, 23,59.9, 27,60.4, 30,60.2, 28.5,59.4, 25,59.5, 23.6,58.9, 23.5,57.7, 21.3,57.3, 21.1,56, 20.9,55.2, 19.9,54.4, 18.4,54.7, 16,54.3, 14,53.9, 11,54.1, 10.2,54.4, 10.1,56.5),
  P(29.1,41.2, 28,42.3, 28.7,44, 29.7,45.2, 30.8,46.4, 33,46.1, 33.5,44.6, 35.5,45.2, 37.5,44.8, 39.5,43.5, 41.5,42, 41.6,41.5, 39,41, 35,42, 33,42, 31,41.1),
  P(49,46.5, 51.5,47, 53.2,46.5, 53,45, 51.3,44.5, 50.3,42.6, 52.8,41.5, 53.8,40.3, 53.8,37.5, 51,36.8, 49,37.7, 49.5,40.3, 48.8,42, 47.5,43.5, 47.3,45, 48.5,46),
].map((pts) => {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { pts, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
});

const rayIn = (pts, x, y) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const inPoly = (poly, x, y) => {
  if (y < poly.minY || y > poly.maxY) return false;
  if (x >= poly.minX && x <= poly.maxX && rayIn(poly.pts, x, y)) return true;
  const x2 = x + 360;
  return x < 0 && x2 >= poly.minX && x2 <= poly.maxX && rayIn(poly.pts, x2, y);
};
const isLand = (lon, lat) => {
  if (lat < -72) return true; // Antarctica
  if (!LAND_RAW.some((p) => inPoly(p, lon, lat))) return false;
  return !WATER.some((p) => inPoly(p, lon, lat));
};
let _dots = null;
const getLandDots = () => {
  if (_dots) return _dots;
  const out = [];
  const step = 2;
  for (let r = 0, lat = -88; lat <= 88; lat += step, r++) {
    const n = Math.max(1, Math.round((360 * Math.cos(lat * D2R)) / step));
    for (let i = 0; i < n; i++) {
      let lon = -180 + ((i + 0.5 + (r % 2) * 0.5) * 360) / n;
      if (lon > 180) lon -= 360;
      if (isLand(lon, lat)) {
        const f = lat * D2R, l = lon * D2R;
        out.push(Math.cos(f) * Math.sin(l), Math.sin(f), Math.cos(f) * Math.cos(l));
      }
    }
  }
  _dots = new Float32Array(out);
  return _dots;
};

/* ───────────────────────── address search ───────────────────────── */

async function searchNominatim(q) {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error("map search unavailable");
  const j = await r.json();
  return j.map((x) => ({ label: x.display_name, lat: x.lat, lon: x.lon }));
}

async function searchWithClaude(q) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: 1000,
      tools: [{ type: "web_search_20250305", name: "web_search" }],
      system: 'You look up real places. Reply with ONLY a JSON array, no markdown and no prose, of up to 4 objects {"name": string, "address": string} for the best matches to the query. For cities or regions, put the city and country in "address". For venues, use a full street address including city and country. Reply [] if unsure.',
      messages: [{ role: "user", content: q }],
    }),
  });
  const d = await r.json();
  const text = (d.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  const m = text.match(/\[[\s\S]*\]/);
  const arr = m ? JSON.parse(m[0]) : [];
  return arr.filter((x) => x && x.address).map((x) => ({ label: x.name && !x.address.startsWith(x.name) ? `${x.name}, ${x.address}` : x.address, lat: "", lon: "" }));
}

const shorten = (label) => {
  const p = label.split(", ");
  return p.length > 4 ? [...p.slice(0, 3), p[p.length - 1]].join(", ") : label;
};

function LocationField({ value, lat, lon, onChange, placeholder }) {
  const [results, setResults] = useState([]);
  const [status, setStatus] = useState("idle"); // idle | loading | empty | failed | claude
  const [open, setOpen] = useState(false);
  const timer = useRef(null);
  const ticket = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const run = async (q, viaClaude) => {
    const mine = ++ticket.current;
    setStatus(viaClaude ? "claude" : "loading");
    setOpen(true);
    try {
      const res = viaClaude ? await searchWithClaude(q) : await searchNominatim(q);
      if (mine !== ticket.current) return;
      setResults(res);
      setStatus(res.length ? "idle" : "empty");
    } catch (e) {
      if (mine !== ticket.current) return;
      setResults([]);
      setStatus("failed");
    }
  };
  const type = (v) => {
    onChange({ location: v, lat: "", lon: "" });
    clearTimeout(timer.current);
    if (v.trim().length >= 3) timer.current = setTimeout(() => run(v.trim(), false), 700);
    else { setOpen(false); setResults([]); }
  };
  const pick = (r) => {
    onChange({ location: shorten(r.label), lat: r.lat, lon: r.lon });
    setOpen(false);
  };

  return (
    <div className="tp-loc">
      <div className="tp-loc-row">
        <input value={value} placeholder={placeholder || "Search a place or type an address"}
          onChange={(e) => type(e.target.value)}
          onFocus={() => results.length && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 180)} />
        <button type="button" className="tp-btn" aria-label="Search map" onClick={() => value.trim() && run(value.trim(), false)}><Search size={16} /></button>
      </div>
      {open && (
        <div className="tp-suggest" role="listbox">
          {status === "loading" && <p>Searching maps…</p>}
          {status === "claude" && <p>Looking that up. This can take a few seconds…</p>}
          {status === "empty" && <p>No matches. Try adding the city{IN_CLAUDE && <>, or{" "}
            <button type="button" className="tp-link" onMouseDown={(e) => { e.preventDefault(); run(value.trim(), true); }}>search with Claude</button></>}.</p>}
          {status === "failed" && <p>Map search isn't reachable from here.{" "}
            {IN_CLAUDE && <><button type="button" className="tp-link" onMouseDown={(e) => { e.preventDefault(); run(value.trim(), true); }}>Try a Claude lookup</button>, or just </>}{IN_CLAUDE ? "type it in." : "Type it in instead."}</p>}
          {results.map((r, i) => (
            <button key={i} type="button" role="option" onMouseDown={(e) => { e.preventDefault(); pick(r); }}>
              <MapPin size={14} />{r.label}
            </button>
          ))}
        </div>
      )}
      {value.trim() && (
        <a className="tp-link" href={mapsUrl(value, lat, lon)} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={13} />Open in Maps
        </a>
      )}
    </div>
  );
}

/* ───────────────────────── small shared pieces ───────────────────────── */

function Modal({ title, onClose, children }) {
  useEffect(() => {
    const h = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="tp-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="tp-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="tp-modal-head">
          <h2>{title}</h2>
          <button className="tp-btn round" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

const Field = ({ label, wide, children }) => (
  <label className={"tp-field" + (wide ? " wide" : "")}><span>{label}</span>{children}</label>
);

function Bar({ booked, planned, total }) {
  const max = Math.max(total || 0, booked + planned, 1);
  const over = total > 0 && booked > total;
  return (
    <div className="tp-bar" aria-hidden="true">
      <i className={over ? "over" : "booked"} style={{ width: `${(booked / max) * 100}%` }} />
      <i className="planned" style={{ width: `${(planned / max) * 100}%` }} />
    </div>
  );
}

function ItemRow({ item, trip, group, dayISO, date, onClick, cur, showDate, showTrip }) {
  const T = TYPES[item.type] || TYPES.other;
  const Icon = T.icon;
  const recurring = isRec(item);
  const end = item.date ? itemEnd(item) : "";
  const multi = !recurring && end && end > item.date;
  let tag = "";
  let when = "";
  if (dayISO && multi) {
    tag = multiTag(item, dayISO);
    when = fmtTime(dayISO === item.date ? item.time : dayISO === end ? item.endTime : "");
  } else if (!multi) {
    when = [fmtTime(item.time), fmtTime(item.endTime)].filter(Boolean).join("–");
  } else {
    tag = `${fmtDate(item.date)} to ${fmtDate(end)}`;
    when = fmtTime(item.time);
  }
  if (showDate && !multi && (date || item.date)) when = [fmtDate(date || item.date), when].filter(Boolean).join(", ");
  return (
    <button className="tp-row" onClick={onClick} style={{ "--c": T.color }}>
      <span className="tp-row-icon"><Icon size={16} /></span>
      <span className="tp-row-main">
        <span className="tp-row-title">
          {item.title}
          {item.status === "idea" && <em className="tp-badge">Idea</em>}
        </span>
        <span className="tp-row-meta">
          {when && <span>{when}</span>}
          {tag && <span>{tag}</span>}
          {recurring && <span><Repeat size={12} />{repeatLabel(item)}</span>}
          {item.location && <span><MapPin size={12} />{item.location}</span>}
          {showTrip && (trip || group) && <span className="tp-trip-tag"><i style={{ background: (trip || group).color }} />{(trip || group).name}</span>}
        </span>
      </span>
      <span className="tp-row-side">
        {item.cost !== "" && item.cost != null && <span className="tp-cost">{money(item.currency || cur, item.cost)}</span>}
        {item.confirmation && <span className="tp-conf" title="Confirmation number">{item.confirmation}</span>}
      </span>
    </button>
  );
}

/* ───────────────────────── money & color inputs ───────────────────────── */

function MoneyInput({ amount, currency, onAmount, onCurrency }) {
  const list = CURRENCY_LIST.some(([c]) => c === currency) ? CURRENCY_LIST : [[currency, currency], ...CURRENCY_LIST];
  return (
    <div className="tp-money">
      <select value={currency} onChange={(e) => onCurrency(e.target.value)} aria-label="Currency">
        {list.map(([c]) => <option key={c} value={c}>{c}</option>)}
      </select>
      <input type="number" min="0" step="0.01" value={amount} placeholder="0" onChange={(e) => onAmount(e.target.value)} aria-label="Amount" />
    </div>
  );
}

function ColorPicker({ value, onChange, extra = [] }) {
  const up = (c) => String(c || "").toUpperCase();
  const custom = [...new Set([...extra, value].map(up).filter((c) => c && !TRIP_COLORS.includes(c)))];
  const valid = /^#[0-9a-f]{6}$/i.test(value || "") ? value : "#ffb3ba";
  return (
    <div className="tp-swatches">
      {[...TRIP_COLORS, ...custom].map((c) => (
        <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={up(value) === c}
          className={up(value) === c ? "on" : ""} style={{ background: c }} onClick={() => onChange(c)} />
      ))}
      <label className="tp-wheel" title="Pick any color">
        <i><Pipette size={12} /></i>
        <input type="color" value={valid} onChange={(e) => onChange(up(e.target.value))} aria-label="Pick any color from a color wheel" />
      </label>
    </div>
  );
}

/* ───────────────────────── forms ───────────────────────── */

function ItemForm({ initial, trips, groups = [], cur, onSave, onDelete, onClose }) {
  const occ = initial._occ;
  const [f, setF] = useState(() => { const { _occ, ...rest } = initial; return rest; });
  const [err, setErr] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const isNew = !initial.id;
  const T = TYPES[f.type];
  const rec = isRec(f);
  const startLabel = rec ? "First date" : f.type === "stay" ? "Check-in date" : "Date";
  const endDateLabel = f.type === "stay" ? "Check-out date" : f.type === "flight" ? "Arrival date (if different)" : "End date (if multi-day)";
  const t1 = f.type === "stay" ? "Check-in time" : f.type === "flight" ? "Departs" : "Starts";
  const t2 = f.type === "stay" ? "Check-out time" : f.type === "flight" ? "Arrives" : "Ends";
  const weekdays = f.repeatDays && f.repeatDays.length ? f.repeatDays : f.date ? [fromISO(f.date).getDay()] : [];
  const toggleDay = (d) => set("repeatDays", weekdays.includes(d) ? weekdays.filter((x) => x !== d) : [...weekdays, d]);

  const submit = () => {
    if (!f.title.trim()) return setErr("Add a title so you can find this later.");
    if ((f.status === "booked" || rec) && !f.date) return setErr("Pick a date, or mark this as an idea to leave it unscheduled.");
    if (f.date && f.endDate && f.endDate < f.date) return setErr("The end date is before the start date.");
    if (rec && f.until && f.until < f.date) return setErr("“Repeat until” is before the first date.");
    if (f.time && f.endTime && !f.endDate && f.endTime <= f.time && f.type !== "flight") return setErr("The end time is before the start time.");
    const out = { ...f, id: f.id || uid(), title: f.title.trim(), cost: f.cost === "" ? "" : Number(f.cost) };
    if (rec) {
      out.endDate = "";
      out.repeatDays = f.repeat === "weekly" ? weekdays : [];
    } else { out.until = ""; out.repeatDays = []; out.skip = []; }
    onSave(out);
  };

  return (
    <Modal title={isNew ? "Add to your plans" : "Edit item"} onClose={onClose}>
      <div className="tp-types" role="radiogroup" aria-label="Type">
        {Object.entries(TYPES).map(([k, v]) => {
          const I = v.icon;
          return (
            <button key={k} role="radio" aria-checked={f.type === k}
              className={"tp-type" + (f.type === k ? " on" : "")} style={{ "--c": v.color }}
              onClick={() => setF((p) => ({ ...p, type: k, status: k === "school" ? "booked" : p.status }))}>
              <I size={15} />{v.label}
            </button>
          );
        })}
      </div>
      <div className="tp-form">
        <Field label="Title" wide><input autoFocus value={f.title} placeholder={T.ph} onChange={(e) => set("title", e.target.value)} /></Field>
        <Field label="Belongs to" wide>
          <select value={f.groupId ? "g:" + f.groupId : f.tripId ? "t:" + f.tripId : ""}
            onChange={(e) => { const v = e.target.value; setF((p) => ({ ...p, tripId: v.startsWith("t:") ? v.slice(2) : "", groupId: v.startsWith("g:") ? v.slice(2) : "" })); }}>
            <option value="">Nothing (personal)</option>
            {groups.length > 0 && <optgroup label="Groups (home base)">{groups.map((g) => <option key={g.id} value={"g:" + g.id}>{g.name}</option>)}</optgroup>}
            {trips.length > 0 && <optgroup label="Trips">{trips.map((t) => <option key={t.id} value={"t:" + t.id}>{t.name}</option>)}</optgroup>}
          </select>
        </Field>
        <Field label={startLabel}><input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} /></Field>
        {!rec && <Field label={endDateLabel}><input type="date" min={f.date || undefined} value={f.endDate} onChange={(e) => set("endDate", e.target.value)} /></Field>}
        <Field label={t1}><input type="time" value={f.time} onChange={(e) => set("time", e.target.value)} /></Field>
        <Field label={t2}><input type="time" value={f.endTime} onChange={(e) => set("endTime", e.target.value)} /></Field>

        <Field label="Repeat" wide={!rec}>
          <select value={f.repeat} onChange={(e) => set("repeat", e.target.value)}>
            <option value="none">Does not repeat</option>
            <option value="daily">Every day</option>
            <option value="weekly">Every week</option>
            <option value="monthly">Every month</option>
          </select>
        </Field>
        {rec && <Field label="Repeat until (optional)"><input type="date" min={f.date || undefined} value={f.until} onChange={(e) => set("until", e.target.value)} /></Field>}
        {f.repeat === "weekly" && (
          <div className="tp-field wide">
            <span>On these days</span>
            <div className="tp-days">
              {DOW1.map((l, d) => (
                <button key={d} type="button" aria-label={DOW[d]} aria-pressed={weekdays.includes(d)}
                  className={weekdays.includes(d) ? "on" : ""} onClick={() => toggleDay(d)}>{l}</button>
              ))}
            </div>
          </div>
        )}

        <div className="tp-field wide">
          <span>Location</span>
          <LocationField value={f.location} lat={f.lat} lon={f.lon} onChange={(p) => setF((x) => ({ ...x, ...p }))} />
        </div>
        {f.type !== "school" && <>
          <Field label="Confirmation number"><input value={f.confirmation} onChange={(e) => set("confirmation", e.target.value)} /></Field>
          <div className="tp-field"><span>Cost</span>
            <MoneyInput amount={f.cost} currency={f.currency || cur} onAmount={(v) => set("cost", v)} onCurrency={(v) => set("currency", v)} />
          </div>
          <Field label="Status" wide>
            <div className="tp-seg">
              {[["booked", "Booked"], ["idea", "Idea, not booked"]].map(([v, l]) => (
                <button key={v} className={f.status === v ? "on" : ""} onClick={() => set("status", v)}>{l}</button>
              ))}
            </div>
          </Field>
        </>}
        <Field label="Notes" wide><textarea rows={3} value={f.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Room number, gate, what to bring…" /></Field>
      </div>
      {rec && !isNew && <p className="tp-note">Changes apply to every repeat of this item.</p>}
      {err && <p className="tp-err" role="alert">{err}</p>}
      <div className="tp-actions">
        {!isNew && (confirmDel
          ? <button className="tp-btn danger" onClick={() => onDelete(f.id)}>{rec ? "Yes, delete all repeats" : "Yes, delete item"}</button>
          : <button className="tp-btn danger" onClick={() => setConfirmDel(true)}>{rec ? "Delete series" : "Delete"}</button>)}
        {!isNew && rec && occ && (
          <button className="tp-btn" onClick={() => onSave({ ...f, skip: [...(f.skip || []), occ] })}>Skip {fmtDate(occ, { month: "short", day: "numeric" })} only</button>
        )}
        <span style={{ flex: 1 }} />
        <button className="tp-btn" onClick={onClose}>Cancel</button>
        <button className="tp-btn primary" onClick={submit}>{isNew ? "Add" : "Save"}</button>
      </div>
    </Modal>
  );
}

function TripForm({ initial, cur, itemCount, groups, usedColors, onSave, onDelete, onClose }) {
  const [f, setF] = useState(() => { const { locations, ...rest } = initial; return rest; });
  const [places, setPlaces] = useState(() => {
    const l = tripLocs(initial).map((x) => ({ id: uid(), location: x.name, lat: x.lat || "", lon: x.lon || "" }));
    return l.length ? l : [{ id: uid(), location: "", lat: "", lon: "" }];
  });
  const [err, setErr] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const isNew = !initial.id;
  const setPlace = (id, patch) => setPlaces((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const submit = () => {
    if (!f.name.trim()) return setErr("Give the trip a name.");
    if (!f.start || !f.end) return setErr("Set both a start and end date.");
    if (f.end < f.start) return setErr("The end date is before the start date.");
    const locs = places.filter((p) => p.location.trim()).map((p) => ({ name: p.location.trim(), lat: p.lat, lon: p.lon }));
    onSave({
      ...f, id: f.id || uid(), name: f.name.trim(), budget: f.budget === "" ? "" : Number(f.budget), budgetCurrency: f.budgetCurrency || cur,
      locations: locs, destination: locs.map((l) => l.name.split(", ")[0]).join(", "),
    });
  };
  return (
    <Modal title={isNew ? "New trip" : "Edit trip"} onClose={onClose}>
      <div className="tp-form">
        <Field label="Trip name" wide><input autoFocus value={f.name} placeholder="e.g. Iberia long weekend" onChange={(e) => set("name", e.target.value)} /></Field>
        {groups.length > 0 && (
          <Field label="Group (an extended stay this trip happens during)" wide>
            <select value={f.groupId || ""} onChange={(e) => set("groupId", e.target.value)}>
              <option value="">Not in a group</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}, {fmtDate(g.start, { month: "short", day: "numeric" })} to {fmtDate(g.end, { month: "short", day: "numeric" })}</option>)}
            </select>
          </Field>
        )}
        <div className="tp-field wide">
          <span>Where are you going?</span>
          {places.map((p) => (
            <div className="tp-place" key={p.id}>
              <LocationField value={p.location} lat={p.lat} lon={p.lon} placeholder="Search a city or place"
                onChange={(patch) => setPlace(p.id, patch)} />
              {places.length > 1 && (
                <button type="button" className="tp-btn round" aria-label="Remove this place"
                  onClick={() => setPlaces((ps) => ps.filter((x) => x.id !== p.id))}><X size={16} /></button>
              )}
            </div>
          ))}
          <button type="button" className="tp-link" onClick={() => setPlaces((ps) => [...ps, { id: uid(), location: "", lat: "", lon: "" }])}>
            <Plus size={14} />Add another place
          </button>
        </div>
        <Field label="Leaving"><input type="date" value={f.start} onChange={(e) => set("start", e.target.value)} /></Field>
        <Field label="Returning"><input type="date" min={f.start || undefined} value={f.end} onChange={(e) => set("end", e.target.value)} /></Field>
        <div className="tp-field wide"><span>Trip budget</span>
          <MoneyInput amount={f.budget} currency={f.budgetCurrency || cur} onAmount={(v) => set("budget", v)} onCurrency={(v) => set("budgetCurrency", v)} />
        </div>
        <div className="tp-field wide">
          <span>Calendar color</span>
          <ColorPicker value={f.color} onChange={(c) => set("color", c)} extra={usedColors} />
        </div>
      </div>
      {err && <p className="tp-err" role="alert">{err}</p>}
      <div className="tp-actions">
        {!isNew && (confirmDel
          ? <button className="tp-btn danger" onClick={() => onDelete(f.id)}>Yes, delete trip and {itemCount} item{itemCount === 1 ? "" : "s"}</button>
          : <button className="tp-btn danger" onClick={() => setConfirmDel(true)}>Delete trip</button>)}
        <span style={{ flex: 1 }} />
        <button className="tp-btn" onClick={onClose}>Cancel</button>
        <button className="tp-btn primary" onClick={submit}>{isNew ? "Create trip" : "Save"}</button>
      </div>
    </Modal>
  );
}

function ExpenseRow({ e, cur, trip, showTrip, onClick }) {
  const v = EXPENSE_CATS[e.category] || EXPENSE_CATS.other, code = e.currency || cur;
  return (
    <button className="tp-row" style={{ "--c": v.color }} onClick={onClick}>
      <span className="tp-row-icon"><i className="tp-dotmk" /></span>
      <span className="tp-row-main">
        <span className="tp-row-title">{e.title || v.label}</span>
        <span className="tp-row-meta">
          <span>{fmtDate(e.date)}</span>
          <span>{v.label}</span>
          {showTrip && trip && <span className="tp-trip-tag"><i style={{ background: trip.color }} />{trip.name}</span>}
          {e.notes && <span>{e.notes}</span>}
        </span>
      </span>
      <span className="tp-row-side">
        <span className="tp-cost">{money(code, e.amount)}</span>
        {code !== cur && <span className="tp-conf">{money(cur, CONV(Number(e.amount) || 0, e.currency))}</span>}
      </span>
    </button>
  );
}

function ExpenseForm({ initial, cur, trips, onSave, onDelete, onClose }) {
  const [f, setF] = useState(initial);
  const [err, setErr] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const isNew = !initial.id;
  const submit = () => {
    if (!(Number(f.amount) > 0)) return setErr("Enter how much it cost.");
    if (!f.date) return setErr("Pick the day you bought it.");
    onSave({ ...f, id: f.id || uid(), title: f.title.trim(), amount: Number(f.amount), currency: f.currency || cur });
  };
  return (
    <Modal title={isNew ? "Add a purchase" : "Edit purchase"} onClose={onClose}>
      <div className="tp-types" role="radiogroup" aria-label="Category">
        {Object.entries(EXPENSE_CATS).map(([k, v]) => {
          return (
            <button key={k} role="radio" aria-checked={f.category === k} className={"tp-type" + (f.category === k ? " on" : "")}
              style={{ "--c": v.color }} onClick={() => set("category", k)}>
              <i className="tp-dotmk" />{v.label}
            </button>
          );
        })}
      </div>
      <div className="tp-form">
        <Field label="What was it? (optional)" wide>
          <input autoFocus value={f.title} placeholder={EXPENSE_CATS[f.category].ph} onChange={(e) => set("title", e.target.value)} />
        </Field>
        <div className="tp-field"><span>Amount</span>
          <MoneyInput amount={f.amount} currency={f.currency || cur} onAmount={(v) => set("amount", v)} onCurrency={(v) => set("currency", v)} />
        </div>
        <Field label="Date"><input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} /></Field>
        <Field label="Trip (optional)" wide>
          <select value={f.tripId || ""} onChange={(e) => set("tripId", e.target.value)}>
            <option value="">Not part of a trip</option>
            {trips.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
        <Field label="Notes" wide><textarea rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Where, who it was for, receipt details…" /></Field>
      </div>
      {err && <p className="tp-err" role="alert">{err}</p>}
      <div className="tp-actions">
        {!isNew && (confirmDel
          ? <button className="tp-btn danger" onClick={() => onDelete(f.id)}>Yes, delete purchase</button>
          : <button className="tp-btn danger" onClick={() => setConfirmDel(true)}>Delete</button>)}
        <span style={{ flex: 1 }} />
        <button className="tp-btn" onClick={onClose}>Cancel</button>
        <button className="tp-btn primary" onClick={submit}>{isNew ? "Add" : "Save"}</button>
      </div>
    </Modal>
  );
}

/* ───────────────────────── calendar views ───────────────────────── */

function MonthGrid({ cursor, items, trips, sel, setSel, today }) {
  const cells = useMemo(() => {
    const start = new Date(cursor.y, cursor.m, 1 - new Date(cursor.y, cursor.m, 1).getDay());
    const out = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      out.push({ iso: toISO(d), inMonth: d.getMonth() === cursor.m, dow: i % 7, day: d.getDate() });
    }
    return out[35].inMonth ? out : out.slice(0, 35);
  }, [cursor.y, cursor.m]);

  return (
    <>
      <div className="tp-dow">{DOW.map((d) => <span key={d}>{d}</span>)}</div>
      <div className="tp-grid">
        {cells.map((c) => {
          const its = itemsOnDate(items, c.iso);
          const trip = trips.find((t) => t.start <= c.iso && c.iso <= t.end);
          const isSel = sel === c.iso;
          const L = c.iso === trip?.start || c.dow === 0 ? 16 : 0;
          const R = trip && (c.iso === trip.end || c.dow === 6) ? 16 : 0;
          const bandStyle = trip ? { background: bandBg(trip.color), borderRadius: `${L}px ${R}px ${R}px ${L}px` } : undefined;
          return (
            <button key={c.iso} onClick={() => setSel(c.iso)} style={bandStyle}
              className={"tp-cell" + (c.inMonth ? "" : " out") + (c.dow === 0 || c.dow === 6 ? " wknd" : "")}
              aria-pressed={isSel}
              aria-label={`${fmtDate(c.iso, { weekday: "long", month: "long", day: "numeric" })}, ${its.length} item${its.length === 1 ? "" : "s"}${trip ? ", " + trip.name : ""}`}>
              <span className="tp-cell-top">
                <span className={"tp-num" + (c.iso === today ? " today" : "") + (isSel ? " sel" : "")}>{c.day}</span>
                {trip && (c.iso === trip.start || c.dow === 0) && <span className="tp-trip-label">{trip.name}</span>}
              </span>
              {its.slice(0, 3).map((i) => (
                <span key={i.id} className="tp-chip" style={{ "--c": TYPES[i.type].color, opacity: i.status === "idea" ? 0.6 : 1 }}>
                  <i className="tp-dot" />{i.time && (c.iso === i.date || isRec(i)) ? fmtTime(i.time) + " " : ""}{i.title}
                </span>
              ))}
              {its.length > 3 && <span className="tp-more">+{its.length - 3} more</span>}
              {its.length > 0 && (
                <span className="tp-dots">
                  {its.slice(0, 4).map((i) => <i key={i.id} className="tp-dot" style={{ "--c": TYPES[i.type].color }} />)}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}

function YearView({ year, items, trips, today, sel, onDay, onMonth }) {
  return (
    <div className="tp-year">
      {Array.from({ length: 12 }, (_, m) => {
        const first = new Date(year, m, 1);
        const count = new Date(year, m + 1, 0).getDate();
        const cells = [];
        for (let i = 0; i < first.getDay(); i++) cells.push(null);
        for (let d = 1; d <= count; d++) cells.push(toISO(new Date(year, m, d)));
        return (
          <div key={m} className="tp-mini">
            <button className="tp-mini-title" onClick={() => onMonth(m)}>{first.toLocaleDateString(undefined, { month: "long" })}</button>
            <div className="tp-mini-grid">
              {DOW1.map((l, i) => <span key={i} className="tp-mini-dow">{l}</span>)}
              {cells.map((iso, i) => {
                if (!iso) return <span key={`b${i}`} />;
                const its = itemsOnDate(items, iso);
                const trip = trips.find((t) => t.start <= iso && iso <= t.end);
                const kinds = [...new Set(its.map((x) => x.type))].slice(0, 3);
                return (
                  <button key={iso} className="tp-mini-cell" onClick={() => onDay(iso)}
                    style={trip ? { background: bandBg(trip.color) } : undefined}
                    aria-label={`${fmtDate(iso, { weekday: "long", month: "long", day: "numeric" })}, ${its.length} item${its.length === 1 ? "" : "s"}`}>
                    <span className={"tp-num mini" + (iso === today ? " today" : "") + (iso === sel ? " sel" : "")}>{fromISO(iso).getDate()}</span>
                    <span className="tp-mini-dots">{kinds.map((k) => <i key={k} style={{ background: TYPES[k].color }} />)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function layoutBlocks(blocks) {
  const sorted = [...blocks].sort((a, b) => a.s - b.s || b.e - a.e);
  const out = [];
  let cluster = [];
  let clusterEnd = -1;
  const flush = () => {
    const lanes = [];
    cluster.forEach((b) => {
      let l = lanes.findIndex((end) => end <= b.s);
      if (l === -1) { l = lanes.length; lanes.push(b.e); } else lanes[l] = b.e;
      b.lane = l;
    });
    cluster.forEach((b) => { b.lanes = lanes.length; out.push(b); });
    cluster = [];
  };
  for (const b of sorted) {
    if (cluster.length && b.s >= clusterEnd) { flush(); clusterEnd = -1; }
    cluster.push(b);
    clusterEnd = Math.max(clusterEnd, b.e);
  }
  if (cluster.length) flush();
  return out;
}

function TimeGrid({ days, items, trips, sel, today, setSel, openItem, addItem }) {
  const cols = days.map((iso) => {
    const allDay = [], timed = [];
    itemsOnDate(items, iso).forEach((i) => {
      const multi = !isRec(i) && i.endDate && i.endDate > i.date;
      if (i.time && !multi) {
        const s = mins(i.time);
        let e = i.endTime && mins(i.endTime) > s ? mins(i.endTime) : s + 60;
        e = Math.min(e, 1440);
        timed.push({ item: i, s, e });
      } else allDay.push(i);
    });
    return { iso, allDay, blocks: layoutBlocks(timed) };
  });
  const every = cols.flatMap((c) => c.blocks);
  const startH = Math.min(7, ...every.map((b) => Math.floor(b.s / 60)));
  const endH = Math.min(24, Math.max(21, ...every.map((b) => Math.ceil(b.e / 60))));
  const hours = Array.from({ length: endH - startH }, (_, k) => startH + k);
  const anyAllDay = cols.some((c) => c.allDay.length);
  const single = days.length === 1;

  return (
    <div className="tp-tg-scroll">
      <div className={"tp-tg" + (single ? " single" : "")} style={{ "--n": days.length, "--hour": `${HOUR}px` }}>
        <div className="tp-tg-row">
          <span />
          {cols.map((c, idx) => {
            const trip = trips.find((t) => t.start <= c.iso && c.iso <= t.end);
            const d = fromISO(c.iso);
            return (
              <div key={c.iso} className="tp-tg-h" style={trip ? { background: bandBg(trip.color) } : undefined}>
                <button className="tp-tg-hbtn" onClick={() => setSel(c.iso)} aria-label={fmtDate(c.iso, { weekday: "long", month: "long", day: "numeric" })}>
                  <span>{DOW[d.getDay()]}</span>
                  <b className={"tp-num big" + (c.iso === today ? " today" : "") + (c.iso === sel ? " sel" : "")}>{d.getDate()}</b>
                </button>
                {trip && (c.iso === trip.start || idx === 0) && <span className="tp-trip-label">{trip.name}</span>}
                <button className="tp-tg-add" aria-label={`Add to ${fmtDate(c.iso)}`} onClick={() => addItem({ date: c.iso })}><Plus size={14} /></button>
              </div>
            );
          })}
        </div>
        {anyAllDay && (
          <div className="tp-tg-row tp-tg-allday">
            <span className="tp-tg-label">all day</span>
            {cols.map((c) => (
              <div key={c.iso}>
                {c.allDay.map((i) => {
                  const T = TYPES[i.type], I = T.icon, end = itemEnd(i);
                  const tm = !isRec(i) && end > i.date ? (c.iso === i.date ? i.time : c.iso === end ? i.endTime : "") : i.time;
                  return (
                    <button key={i.id} className="tp-ad" style={{ "--c": T.color, opacity: i.status === "idea" ? 0.6 : 1 }} onClick={() => openItem(i, c.iso)}>
                      <I size={12} /><span>{i.title}</span>
                      <em>{[multiTag(i, c.iso), fmtTime(tm)].filter(Boolean).join(" ")}</em>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}
        <div className="tp-tg-row tp-tg-body" style={{ height: hours.length * HOUR }}>
          <div className="tp-tg-gutter">
            {hours.map((h) => <span key={h} style={{ top: (h - startH) * HOUR }}>{fmtTime(`${pad(h)}:00`)}</span>)}
          </div>
          {cols.map((c) => (
            <div key={c.iso} className="tp-tg-col"
              onClick={(e) => {
                if (e.target !== e.currentTarget) return;
                const h = Math.min(23, startH + Math.floor(e.nativeEvent.offsetY / HOUR));
                addItem({ date: c.iso, time: `${pad(h)}:00`, endTime: `${pad(Math.min(h + 1, 23))}:${h === 23 ? "59" : "00"}` });
              }}>
              {c.blocks.map((b) => {
                const T = TYPES[b.item.type];
                const tall = (b.e - b.s) >= 60;
                return (
                  <button key={b.item.id} className="tp-blk"
                    style={{
                      "--c": T.color, opacity: b.item.status === "idea" ? 0.65 : 1,
                      top: ((b.s - startH * 60) / 60) * HOUR, height: Math.max(((b.e - b.s) / 60) * HOUR - 2, 24),
                      left: `calc(${(b.lane / b.lanes) * 100}% + 2px)`, width: `calc(${100 / b.lanes}% - 4px)`,
                    }}
                    onClick={(e) => { e.stopPropagation(); openItem(b.item, c.iso); }}>
                    <b>{b.item.title}</b>
                    <span>{[fmtTime(b.item.time), fmtTime(b.item.endTime)].filter(Boolean).join("–")}</span>
                    {tall && b.item.location && <span>{b.item.location}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function CalendarView({ data, setData, openItem, addItem, goTrip }) {
  const today = todayISO();
  const view = data.calView || "month";
  const hidden = data.hiddenTypes || [];
  const [anchor, setAnchor] = useState(today);
  const [sel, setSel] = useState(today);
  const tripById = (id) => data.trips.find((t) => t.id === id);
  const items = useMemo(() => data.items.filter((i) => !(data.hiddenTypes || []).includes(i.type)), [data.items, data.hiddenTypes]);

  const a = fromISO(anchor);
  const weekStart = addDays(anchor, -a.getDay());
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const toggleType = (k) => setData((d) => {
    const h = d.hiddenTypes || [];
    return { ...d, hiddenTypes: h.includes(k) ? h.filter((x) => x !== k) : [...h, k] };
  });
  const setViewMode = (v) => {
    const inPeriod = view === "month" ? (iso) => iso.slice(0, 7) === anchor.slice(0, 7)
      : view === "year" ? (iso) => iso.slice(0, 4) === anchor.slice(0, 4)
      : view === "week" ? (iso) => weekDays.includes(iso) : (iso) => iso === anchor;
    const next = inPeriod(sel) ? sel : anchor;
    setAnchor(next);
    if (v === "day") setSel(next);
    setData((d) => ({ ...d, calView: v }));
  };
  const move = (n) => {
    if (view === "month") setAnchor(toISO(new Date(a.getFullYear(), a.getMonth() + n, 1)));
    else if (view === "year") setAnchor(toISO(new Date(a.getFullYear() + n, 0, 1)));
    else if (view === "week") setAnchor(addDays(anchor, 7 * n));
    else { const d = addDays(anchor, n); setAnchor(d); setSel(d); }
  };
  const goToday = () => { setAnchor(today); setSel(today); };

  let title = "", sub = "";
  if (view === "month") { title = a.toLocaleDateString(undefined, { month: "long" }); sub = String(a.getFullYear()); }
  else if (view === "year") title = String(a.getFullYear());
  else if (view === "week") {
    const m = { month: "short", day: "numeric" };
    title = `${fmtDate(weekDays[0], m)} – ${fmtDate(weekDays[6], m)}`;
    sub = String(fromISO(weekDays[6]).getFullYear());
  } else { title = fmtDate(anchor, { weekday: "long" }); sub = fmtDate(anchor, { month: "long", day: "numeric" }); }

  const selItems = itemsOnDate(items, sel);
  const selTrip = data.trips.find((t) => t.start <= sel && sel <= t.end);

  const upcoming = useMemo(() => {
    const booked = items.filter((x) => x.status === "booked");
    const seen = new Map();
    for (let n = 0; n < 75; n++) {
      const d = addDays(today, n);
      for (const i of itemsOnDate(booked, d)) {
        if (seen.has(i.id)) continue;
        if (!isRec(i) && i.date !== d && n !== 0) continue;
        seen.set(i.id, { item: i, date: d });
      }
    }
    return [...seen.values()].sort((x, y) => x.date.localeCompare(y.date) || byTime(x.item, y.item)).slice(0, 6);
  }, [items, today]);

  return (
    <div className={"tp-cal-wrap" + (view === "month" ? "" : " single")}>
      <section aria-label="Calendar">
        <div className="tp-cal-head">
          <h2>{title}{sub && <span>{sub}</span>}</h2>
          <div className="tp-cal-nav">
            <div className="tp-switch" role="tablist" aria-label="Calendar view">
              {VIEWS.map(([k, l]) => (
                <button key={k} role="tab" aria-selected={view === k} className={view === k ? "on" : ""} onClick={() => setViewMode(k)}>{l}</button>
              ))}
            </div>
            <button className="tp-btn" onClick={goToday}>Today</button>
            <button className="tp-btn round" onClick={() => move(-1)} aria-label="Previous"><ChevronLeft size={18} /></button>
            <button className="tp-btn round" onClick={() => move(1)} aria-label="Next"><ChevronRight size={18} /></button>
          </div>
        </div>

        <div className="tp-legend" role="group" aria-label="Show or hide item types">
          {Object.entries(TYPES).map(([k, v]) => {
            const off = hidden.includes(k);
            return (
              <button key={k} className={"tp-leg" + (off ? " off" : "")} aria-pressed={!off} style={{ "--c": v.color }} onClick={() => toggleType(k)}>
                <i />{v.label}
              </button>
            );
          })}
          {hidden.length > 0 && <button className="tp-link" onClick={() => setData((d) => ({ ...d, hiddenTypes: [] }))}>Show all</button>}
        </div>

        {view === "month" && <MonthGrid cursor={{ y: a.getFullYear(), m: a.getMonth() }} items={items} trips={data.trips} sel={sel} setSel={setSel} today={today} />}
        {(view === "week" || view === "day") && (
          <TimeGrid days={view === "week" ? weekDays : [anchor]} items={items} trips={data.trips} sel={sel} today={today}
            setSel={setSel} openItem={openItem} addItem={addItem} />
        )}
        {view === "year" && (
          <YearView year={a.getFullYear()} items={items} trips={data.trips} today={today} sel={sel}
            onDay={(iso) => { setSel(iso); setAnchor(iso); setData((d) => ({ ...d, calView: "day" })); }}
            onMonth={(m) => { setAnchor(toISO(new Date(a.getFullYear(), m, 1))); setData((d) => ({ ...d, calView: "month" })); }} />
        )}
      </section>

      {view === "month" && (
        <aside>
          <div className="tp-side">
            <div className="tp-side-head">
              <div>
                <h3>{fmtDate(sel, { weekday: "long" })}</h3>
                <p>{fmtDate(sel, { month: "long", day: "numeric", year: "numeric" })}</p>
              </div>
              <button className="tp-btn primary round" aria-label="Add to this day" onClick={() => addItem({ date: sel, tripId: selTrip ? selTrip.id : "" })}><Plus size={18} /></button>
            </div>
            {selTrip && (
              <button className="tp-link" onClick={() => goTrip(selTrip.id)}>
                <span className="tp-swatch" style={{ background: selTrip.color }} />{selTrip.name}, open itinerary
              </button>
            )}
            {selItems.length === 0
              ? <p className="tp-empty">Nothing on this day.</p>
              : selItems.map((i) => <ItemRow key={i.id} item={i} dayISO={sel} cur={data.currency} trip={tripById(i.tripId)} onClick={() => openItem(i, sel)} />)}
          </div>
          <div className="tp-side">
            <h4>Coming up</h4>
            {upcoming.length === 0
              ? <p className="tp-empty">Booked items from today onward will show up here.</p>
              : upcoming.map(({ item, date }) => <ItemRow key={item.id} item={item} date={date} showDate showTrip cur={data.currency} trip={tripById(item.tripId)} group={(data.groups || []).find((g) => g.id === item.groupId)} onClick={() => openItem(item, date)} />)}
          </div>
        </aside>
      )}
    </div>
  );
}

/* ───────────────────────── trip groups ───────────────────────── */

function GroupForm({ initial, cur, tripCount, usedColors, onSave, onDelete, onClose }) {
  const [f, setF] = useState(() => { const { place, ...rest } = initial; return rest; });
  const [place, setPlace] = useState(() => ({
    location: initial.place ? initial.place.name : "", lat: initial.place ? initial.place.lat || "" : "", lon: initial.place ? initial.place.lon || "" : "",
  }));
  const [err, setErr] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const isNew = !initial.id;
  const submit = () => {
    if (!f.name.trim()) return setErr("Give the group a name, like “Spring in Barcelona”.");
    if (!f.start || !f.end) return setErr("Set when the stay starts and ends.");
    if (f.end < f.start) return setErr("The end date is before the start date.");
    onSave({
      ...f, id: f.id || uid(), name: f.name.trim(), budget: f.budget === "" ? "" : Number(f.budget), budgetCurrency: f.budgetCurrency || cur,
      place: place.location.trim() ? { name: place.location.trim(), lat: place.lat, lon: place.lon } : null,
    });
  };
  return (
    <Modal title={isNew ? "New group" : "Edit group"} onClose={onClose}>
      <p className="tp-note" style={{ marginTop: 0, marginBottom: 14 }}>A group is a longer stay in one place. Weekend trips you take during it live inside it.</p>
      <div className="tp-form">
        <Field label="Group name" wide><input autoFocus value={f.name} placeholder="e.g. Spring quarter in Barcelona" onChange={(e) => set("name", e.target.value)} /></Field>
        <div className="tp-field wide">
          <span>Where will you be based?</span>
          <LocationField value={place.location} lat={place.lat} lon={place.lon} placeholder="Search a city"
            onChange={(patch) => setPlace((p) => ({ ...p, ...patch }))} />
        </div>
        <Field label="Stay starts"><input type="date" value={f.start} onChange={(e) => set("start", e.target.value)} /></Field>
        <Field label="Stay ends"><input type="date" min={f.start || undefined} value={f.end} onChange={(e) => set("end", e.target.value)} /></Field>
        <div className="tp-field wide"><span>Travel budget for the whole stay</span>
          <MoneyInput amount={f.budget} currency={f.budgetCurrency || cur} onAmount={(v) => set("budget", v)} onCurrency={(v) => set("budgetCurrency", v)} />
        </div>
        <div className="tp-field wide">
          <span>Color</span>
          <ColorPicker value={f.color} onChange={(c) => set("color", c)} extra={usedColors} />
        </div>
      </div>
      {err && <p className="tp-err" role="alert">{err}</p>}
      <div className="tp-actions">
        {!isNew && (confirmDel
          ? <button className="tp-btn danger" onClick={() => onDelete(f.id)}>Yes, delete group{tripCount ? ` (${tripCount} trip${tripCount === 1 ? "" : "s"} kept)` : ""}</button>
          : <button className="tp-btn danger" onClick={() => setConfirmDel(true)}>Delete group</button>)}
        <span style={{ flex: 1 }} />
        <button className="tp-btn" onClick={onClose}>Cancel</button>
        <button className="tp-btn primary" onClick={submit}>{isNew ? "Create group" : "Save"}</button>
      </div>
    </Modal>
  );
}

/* ───────────────────────── the globe ───────────────────────── */

function GlobeCanvas({ pins, selectedId, onPick, theme }) {
  const wrap = useRef(null);
  const canvasRef = useRef(null);
  const st = useRef({ lon: 10, lat: 24, vx: 0, drag: false, moved: 0, lx: 0, ly: 0, hover: null, target: null, size: 420, dpr: 1, colors: null, hits: [] });
  const pinsRef = useRef(pins); pinsRef.current = pins;
  const selRef = useRef(selectedId); selRef.current = selectedId;
  const pickRef = useRef(onPick); pickRef.current = onPick;
  const clampLat = (v) => Math.max(-60, Math.min(60, v));

  useEffect(() => {
    const p = pinsRef.current[0];
    if (p) { st.current.lon = p.lon; st.current.lat = clampLat(p.lat); }
  }, []);

  useEffect(() => {
    const p = pinsRef.current.find((x) => x.id === selectedId);
    if (p) st.current.target = { lon: p.lon, lat: clampLat(p.lat) };
  }, [selectedId]);

  useEffect(() => {
    const cs = getComputedStyle(wrap.current);
    const g = (n) => cs.getPropertyValue(n).trim();
    st.current.colors = { ink: g("--ink"), surface: g("--surface"), surface2: g("--surface2"), accent: g("--accent"), bg: g("--bg") };
  }, [theme]);

  useEffect(() => {
    const el = wrap.current;
    const apply = () => {
      const size = Math.max(260, Math.min(640, el.clientWidth));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const c = canvasRef.current;
      c.width = Math.round(size * dpr); c.height = Math.round(size * dpr);
      c.style.width = size + "px"; c.style.height = size + "px";
      st.current.size = size; st.current.dpr = dpr;
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let raf;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dots = getLandDots();
    const TAU = Math.PI * 2;

    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const s = st.current, c = canvasRef.current;
      if (!c || !s.colors) return;
      const ctx = c.getContext("2d");
      const size = s.size, R = size * 0.42, cx = size / 2, cy = size / 2;

      if (!s.drag) {
        if (s.target) {
          const dl = ((s.target.lon - s.lon + 540) % 360) - 180;
          s.lon += dl * 0.09; s.lat += (s.target.lat - s.lat) * 0.09;
          if (Math.abs(dl) < 0.1 && Math.abs(s.target.lat - s.lat) < 0.1) s.target = null;
        } else {
          s.lon += s.vx; s.vx *= 0.94;
          if (!reduce && !selRef.current && !s.hover && Math.abs(s.vx) < 0.03) s.lon -= 0.12;
        }
      }
      s.lon = ((s.lon + 540) % 360) - 180;
      s.lat = Math.max(-75, Math.min(75, s.lat));

      const col = s.colors;
      const L = s.lon * D2R, cL = Math.cos(L), sL = Math.sin(L);
      const p0 = s.lat * D2R, sin0 = Math.sin(p0), cos0 = Math.cos(p0);
      const proj = (lat, lon) => {
        const f = lat * D2R, l = lon * D2R - L, cp = Math.cos(f);
        const x = cp * Math.sin(l), y = Math.sin(f), z = cp * Math.cos(l);
        return [cx + R * x, cy - R * (y * cos0 - z * sin0), y * sin0 + z * cos0];
      };

      ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      // ocean
      const g = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R * 1.05);
      g.addColorStop(0, col.surface2); g.addColorStop(1, col.surface);
      ctx.globalAlpha = 1; ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();

      // graticule
      ctx.strokeStyle = col.ink; ctx.lineWidth = 1; ctx.globalAlpha = 0.07;
      const line = (pts) => {
        ctx.beginPath();
        let pen = false;
        for (const [la, lo] of pts) {
          const q = proj(la, lo);
          if (q[2] > 0) { if (pen) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); pen = true; } else pen = false;
        }
        ctx.stroke();
      };
      for (let lo = -150; lo <= 180; lo += 30) { const pts = []; for (let la = -80; la <= 80; la += 8) pts.push([la, lo]); line(pts); }
      for (let la = -60; la <= 60; la += 30) { const pts = []; for (let lo = -180; lo <= 180; lo += 8) pts.push([la, lo]); line(pts); }

      // land, drawn as dots
      const rf = size / 190;
      const front = new Path2D(), edge = new Path2D();
      for (let i = 0; i < dots.length; i += 3) {
        const x0 = dots[i], y = dots[i + 1], z0 = dots[i + 2];
        const x = x0 * cL - z0 * sL, z = z0 * cL + x0 * sL;
        const zz = y * sin0 + z * cos0;
        if (zz <= 0) continue;
        const sx = cx + R * x, sy = cy - R * (y * cos0 - z * sin0);
        const P2 = zz > 0.4 ? front : edge, r = zz > 0.4 ? rf : rf * 0.7;
        P2.moveTo(sx + r, sy); P2.arc(sx, sy, r, 0, TAU);
      }
      ctx.fillStyle = col.ink;
      ctx.globalAlpha = 0.36; ctx.fill(front);
      ctx.globalAlpha = 0.16; ctx.fill(edge);

      // rim
      ctx.globalAlpha = 0.14; ctx.strokeStyle = col.ink; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();

      // pins
      const vis = [];
      for (const p of pinsRef.current) {
        const q = proj(p.lat, p.lon);
        if (q[2] > 0.02) vis.push({ p, x: q[0], y: q[1], z: q[2] });
      }
      vis.sort((a, b) => a.z - b.z);
      s.hits = vis.map((v) => ({ id: v.p.id, x: v.x, y: v.y }));
      const tsec = now / 1000;
      for (const v of vis) {
        const { p, x, y, z } = v;
        const isSel = selRef.current === p.id, isHov = s.hover === p.id;
        const a = Math.min(1, z * 5);
        const rr = (size / 70) * (isSel || isHov ? 1.25 : 1);
        ctx.globalAlpha = a;
        if (p.kind === "base") {
          ctx.beginPath(); ctx.arc(x, y, rr * 1.5, 0, TAU);
          ctx.fillStyle = col.surface2; ctx.fill();
          ctx.lineWidth = 3.5; ctx.strokeStyle = p.color; ctx.stroke();
          ctx.lineWidth = 1; ctx.strokeStyle = col.ink; ctx.globalAlpha = a * 0.3;
          ctx.beginPath(); ctx.arc(x, y, rr * 1.5 + 2, 0, TAU); ctx.stroke();
          ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(x, y, rr * 0.5, 0, TAU); ctx.fillStyle = col.ink; ctx.fill();
        } else {
          if (p.status !== "past" && !reduce) {
            const ph = (tsec * 0.8) % 1;
            ctx.beginPath(); ctx.arc(x, y, rr + ph * rr * 2.2, 0, TAU);
            ctx.strokeStyle = p.color; ctx.lineWidth = 2.5; ctx.globalAlpha = a * (1 - ph) * 0.9; ctx.stroke();
            ctx.globalAlpha = a;
          }
          ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU);
          if (p.status === "future") {
            ctx.fillStyle = col.surface2; ctx.fill();
            ctx.lineWidth = 3.5; ctx.strokeStyle = p.color; ctx.stroke();
            ctx.lineWidth = 1; ctx.strokeStyle = col.ink; ctx.globalAlpha = a * 0.3;
            ctx.beginPath(); ctx.arc(x, y, rr + 2, 0, TAU); ctx.stroke();
          } else {
            ctx.fillStyle = p.color; ctx.fill();
            ctx.lineWidth = 1.6; ctx.strokeStyle = col.ink; ctx.globalAlpha = a * 0.5; ctx.stroke();
          }
          ctx.globalAlpha = a;
        }
        if (isSel) { ctx.beginPath(); ctx.arc(x, y, rr * 2.2, 0, TAU); ctx.lineWidth = 2; ctx.strokeStyle = col.accent; ctx.stroke(); }
      }

      // labels
      ctx.globalAlpha = 1;
      const fs = Math.max(11, Math.round(size / 34));
      ctx.font = `600 ${fs}px ui-rounded,"SF Pro Rounded",system-ui,sans-serif`;
      ctx.textBaseline = "middle";
      for (const v of vis) {
        const many = pinsRef.current.length <= 8 && v.z > 0.5;
        if (!(many || selRef.current === v.p.id || s.hover === v.p.id)) continue;
        const text = v.p.label;
        const w = ctx.measureText(text).width + 18, h = fs + 12;
        let lx = v.x + 16; if (lx + w > size - 4) lx = v.x - 16 - w;
        const ly = Math.max(4, Math.min(size - h - 4, v.y - h / 2));
        ctx.globalAlpha = Math.min(1, v.z * 4) * 0.96;
        ctx.fillStyle = col.surface2;
        ctx.beginPath();
        const rad = h / 2;
        ctx.moveTo(lx + rad, ly); ctx.arcTo(lx + w, ly, lx + w, ly + h, rad); ctx.arcTo(lx + w, ly + h, lx, ly + h, rad);
        ctx.arcTo(lx, ly + h, lx, ly, rad); ctx.arcTo(lx, ly, lx + w, ly, rad); ctx.closePath();
        ctx.shadowColor = "rgba(0,0,0,.18)"; ctx.shadowBlur = 8; ctx.fill(); ctx.shadowBlur = 0;
        ctx.fillStyle = col.ink; ctx.fillText(text, lx + 9, ly + h / 2 + 0.5);
      }
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const hitAt = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = 20;
    for (const h of st.current.hits) { const d = Math.hypot(h.x - x, h.y - y); if (d < bd) { bd = d; best = h; } }
    return best;
  };
  const down = (e) => {
    const s = st.current;
    s.drag = true; s.moved = 0; s.lx = e.clientX; s.ly = e.clientY; s.vx = 0; s.target = null;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.style.cursor = "grabbing";
  };
  const move = (e) => {
    const s = st.current;
    if (s.drag) {
      const dx = e.clientX - s.lx, dy = e.clientY - s.ly, k = 57.3 / (s.size * 0.42);
      s.moved += Math.abs(dx) + Math.abs(dy);
      s.lon -= dx * k; s.lat += dy * k; s.vx = -dx * k * 0.6;
      s.lx = e.clientX; s.ly = e.clientY;
    } else {
      const h = hitAt(e);
      s.hover = h ? h.id : null;
      e.currentTarget.style.cursor = h ? "pointer" : "grab";
    }
  };
  const up = (e) => {
    const s = st.current, was = s.drag;
    s.drag = false;
    e.currentTarget.style.cursor = "grab";
    if (was && s.moved < 6) { const h = hitAt(e); pickRef.current(h ? h.id : null); }
  };

  return (
    <div className="tp-globe-wrap" ref={wrap}>
      <canvas ref={canvasRef} role="img" aria-label="A globe with pins for each place you've traveled. Use the places list to focus a location."
        onPointerDown={down} onPointerMove={move} onPointerUp={up}
        onPointerCancel={() => { st.current.drag = false; }}
        onPointerLeave={() => { st.current.hover = null; }} />
      <div className="tp-globe-hint">Drag to spin, tap a pin for details</div>
    </div>
  );
}

/* ───────────────────────── home (landing page) ───────────────────────── */

function HomeView({ data, setData, goTrip, goTrips, newTrip, loadSample, theme }) {
  const today = todayISO();
  const [selected, setSelected] = useState(null);
  const attempted = useRef(new Set());
  const running = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const raw = useMemo(() => {
    const out = [];
    data.trips.forEach((t) => tripLocs(t).forEach((l, idx) => out.push({ trip: t, idx, loc: l, c: coordsFor(l) })));
    return out;
  }, [data.trips]);
  const rawRef = useRef(raw); rawRef.current = raw;

  // places that aren't in the built-in list get looked up once, then remembered
  useEffect(() => {
    if (running.current) return;
    running.current = true;
    (async () => {
      while (alive.current) {
        const r = rawRef.current.find((x) => !x.c && !attempted.current.has(`${x.trip.id}:${x.idx}`));
        if (!r) break;
        attempted.current.add(`${r.trip.id}:${r.idx}`);
        try {
          const res = await searchNominatim(r.loc.name);
          if (res[0] && alive.current) {
            setData((d) => ({
              ...d,
              trips: d.trips.map((t) => (t.id !== r.trip.id ? t : { ...t, locations: tripLocs(t).map((l, i) => (i === r.idx ? { ...l, lat: res[0].lat, lon: res[0].lon } : l)) })),
            }));
          }
        } catch (e) { /* map search unavailable; the place stays in the "not pinned yet" note */ }
        await new Promise((ok) => setTimeout(ok, 1100));
      }
      running.current = false;
    })();
  }, [data.trips]);

  const statusOf = (t) => (t.end < today ? "past" : t.start <= today ? "now" : "future");
  const rank = { now: 0, future: 1, past: 2 };

  const pins = useMemo(() => {
    const map = new Map();
    raw.forEach((r) => {
      if (!r.c) return;
      const key = `${Math.round(r.c[0] * 5)}:${Math.round(r.c[1] * 5)}`;
      if (!map.has(key)) map.set(key, { id: key, lat: r.c[0], lon: r.c[1], label: r.loc.name.split(", ")[0], kind: "trip", trips: [] });
      map.get(key).trips.push(r.trip);
    });
    const list = [...map.values()].map((p) => {
      const ordered = [...p.trips].sort((a, b) => a.start.localeCompare(b.start));
      const sts = ordered.map(statusOf);
      const status = sts.includes("now") ? "now" : sts.every((x) => x === "past") ? "past" : "future";
      const chosen = status === "past" ? ordered[ordered.length - 1] : ordered.find((t) => statusOf(t) === status);
      return { ...p, trips: ordered, status, color: chosen.color, sortDate: chosen.start };
    });
    (data.groups || []).forEach((g) => {
      const c = g.place ? coordsFor(g.place) : null;
      if (c) list.push({ id: `base:${g.id}`, lat: c[0], lon: c[1], label: g.name, kind: "base", status: statusOf(g), color: g.color, group: g, sortDate: g.start });
    });
    return list.sort((a, b) => rank[a.status] - rank[b.status] || (a.status === "past" ? b.sortDate.localeCompare(a.sortDate) : a.sortDate.localeCompare(b.sortDate)));
  }, [raw, data.groups, today]);

  const unplaced = [...new Set(raw.filter((r) => !r.c).map((r) => r.loc.name.split(", ")[0]))];
  const selPin = pins.find((p) => p.id === selected);
  const next = [...data.trips].filter((t) => t.end >= today).sort((a, b) => a.start.localeCompare(b.start))[0];
  const daysAway = data.trips.reduce((n, t) => (t.start <= today ? n + diffDays(t.start, t.end < today ? t.end : today) + 1 : n), 0);
  const tripPins = pins.filter((p) => p.kind === "trip").length;
  const empty = data.trips.length === 0 && !(data.groups || []).length;

  return (
    <div className="tp-home">
      <div className="tp-home-copy">
        <h1>Trip Tracker</h1>
        <p className="tp-lede">
          {empty ? "Pin every weekend away on your own globe." : `${tripPins} place${tripPins === 1 ? "" : "s"} pinned from ${data.trips.length} trip${data.trips.length === 1 ? "" : "s"}.`}
        </p>

        {empty ? (
          <div className="tp-actions" style={{ marginTop: 0 }}>
            <button className="tp-btn primary" onClick={() => newTrip()}><Plus size={16} />Create your first trip</button>
            <button className="tp-btn" onClick={() => loadSample(false)}>Load a sample trip</button>
          </div>
        ) : (
          <div className="tp-stats">
            <div className="tp-stat"><span>Places</span><b>{tripPins}</b></div>
            <div className="tp-stat"><span>Trips</span><b>{data.trips.length}</b></div>
            <div className="tp-stat"><span>Days away</span><b>{daysAway}</b></div>
          </div>
        )}

        {next && (
          <div className="tp-next">
            <div>
              <h4>{statusOf(next) === "now" ? "Happening now" : "Next up"}</h4>
              <b>{next.name}</b>
              <span className="tp-sub">{tripWhere(next) ? tripWhere(next) + ", " : ""}{tripStatus(next, today).toLowerCase()}</span>
            </div>
            <button className="tp-btn" onClick={() => goTrip(next.id)}>Open</button>
          </div>
        )}

        {pins.length > 0 && (
          <div>
            <h4>Places</h4>
            <div className="tp-places-list">
              {pins.map((p) => (
                <button key={p.id} className={"tp-prow" + (selected === p.id ? " on" : "")} onClick={() => setSelected((cur) => (cur === p.id ? null : p.id))}>
                  <i className={"tp-mk " + (p.kind === "base" ? "base" : p.status)} style={{ "--c": p.color }} />
                  <span className="tp-prow-main">
                    <b>{p.label}</b>
                    <span>{p.kind === "base" ? `Home base, ${tripStatus(p.group, today).toLowerCase()}` : p.trips.length > 1 ? `${p.trips.length} trips` : `${p.trips[0].name}, ${tripStatus(p.trips[0], today).toLowerCase()}`}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
        {unplaced.length > 0 && (
          <p className="tp-note">Not on the globe yet: {unplaced.join(", ")}. Edit the trip and pick the place from the map search to pin it.</p>
        )}
      </div>

      <div className="tp-home-globe">
        <GlobeCanvas pins={pins} selectedId={selected} onPick={(id) => setSelected((cur) => (id && cur !== id ? id : null))} theme={theme} />
        <div className="tp-globe-legend">
          <span><i className="tp-mk past" style={{ "--c": "#FFB3BA" }} />Been there</span>
          <span><i className="tp-mk future" style={{ "--c": "#BAE1FF" }} />Coming up</span>
          <span><i className="tp-mk base" style={{ "--c": "#DCC6FF" }} />Home base</span>
        </div>
        {selPin && (
          <div className="tp-selcard">
            <h3>{selPin.label}</h3>
            {selPin.kind === "base" ? (
              <div className="tp-selrow">
                <span>{fmtDate(selPin.group.start, { month: "short", day: "numeric" })} to {fmtDate(selPin.group.end, { month: "short", day: "numeric", year: "numeric" })}, home base</span>
                <button className="tp-link" onClick={goTrips}>See its trips</button>
              </div>
            ) : selPin.trips.map((t) => (
              <div className="tp-selrow" key={t.id}>
                <span><i className="tp-mk past" style={{ "--c": t.color }} />{t.name}, {fmtDate(t.start, { month: "short", day: "numeric" })} to {fmtDate(t.end, { month: "short", day: "numeric" })}</span>
                <button className="tp-link" onClick={() => goTrip(t.id)}>Open trip</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────── trips ───────────────────────── */

function TripsView({ data, tripId, setTripId, openItem, addItem, editTrip, newTrip, editGroup, newGroup, loadSample, onAddExpense, onEditExpense }) {
  const today = todayISO();
  const cur = data.currency;
  const [tab, setTab] = useState("itinerary");
  useEffect(() => setTab("itinerary"), [tripId]);
  const trip = data.trips.find((t) => t.id === tripId);

  const groups = [...(data.groups || [])].sort((a, b) => a.start.localeCompare(b.start));
  if (!trip) {
    const byStart = (a, b) => a.start.localeCompare(b.start);
    const tripCard = (t) => {
      const its = data.items.filter((i) => i.tripId === t.id);
      const booked = sumBy(its, "booked") + miscOfTrips(data, [t.id]), planned = sumBy(its, "idea");
      return (
        <button key={t.id} className="tp-trip" onClick={() => setTripId(t.id)}>
          <span className="tp-trip-top">
            <span className="tp-trip-name"><i style={{ background: t.color }} />{t.name}</span>
            <span className={"tp-pill" + (today >= t.start && today <= t.end ? " now" : "")}>{tripStatus(t, today)}</span>
          </span>
          <span className="tp-trip-sub">{tripWhere(t) || "No place added"}</span>
          <span className="tp-trip-sub">{fmtDate(t.start)} to {fmtDate(t.end)}</span>
          <Bar booked={booked} planned={planned} total={budgetOf(t)} />
          <span className="tp-trip-foot">
            <span>{its.length} item{its.length === 1 ? "" : "s"}</span>
            <span>{money(cur, booked)}{budgetOf(t) > 0 ? ` of ${money(cur, budgetOf(t))}` : " spent"}</span>
          </span>
        </button>
      );
    };
    const ungrouped = data.trips.filter((t) => !groups.some((g) => g.id === t.groupId)).sort(byStart);
    const nothing = data.trips.length === 0 && groups.length === 0;
    return (
      <div>
        <div className="tp-page-head">
          <h2>Trips</h2>
          <div className="tp-actions" style={{ margin: 0 }}>
            <button className="tp-btn" onClick={() => newGroup()}><Layers size={16} />New group</button>
            <button className="tp-btn primary" onClick={() => newTrip()}><Plus size={16} />New trip</button>
          </div>
        </div>
        {nothing ? (
          <div className="tp-blank">
            <h3>No trips yet</h3>
            <p>Make a trip for each weekend away. If you'll be somewhere for a whole season, start a group for the stay and add your weekend trips inside it.</p>
            <div className="tp-actions" style={{ justifyContent: "center" }}>
              <button className="tp-btn primary" onClick={() => newTrip()}><Plus size={16} />Create your first trip</button>
              <button className="tp-btn" onClick={() => newGroup()}><Layers size={16} />Start a group</button>
              <button className="tp-btn" onClick={() => loadSample(true)}>Load a sample trip</button>
            </div>
          </div>
        ) : (
          <>
            {groups.map((g) => {
              const members = data.trips.filter((t) => t.groupId === g.id).sort(byStart);
              const its = data.items.filter((i) => members.some((t) => t.id === i.tripId) || i.groupId === g.id);
              const booked = sumBy(its, "booked") + miscOfTrips(data, members.map((t) => t.id)), planned = sumBy(its, "idea");
              const gb = budgetOf(g);
              const groupItems = data.items.filter((i) => i.groupId === g.id)
                .sort((a, b) => (a.date || "9").localeCompare(b.date || "9") || byTime(a, b));
              return (
                <section key={g.id} className="tp-gsec" style={{ "--gc": g.color }}>
                  <div className="tp-ghead">
                    <div>
                      <h3><i />{g.name}</h3>
                      <p className="tp-sub">{g.place ? g.place.name.split(", ")[0] + ", " : ""}{fmtDate(g.start, { month: "short", day: "numeric" })} to {fmtDate(g.end, { month: "short", day: "numeric", year: "numeric" })}, {tripStatus(g, today).toLowerCase()}</p>
                    </div>
                    <div className="tp-actions" style={{ margin: 0 }}>
                      <button className="tp-btn" onClick={() => editGroup(g)}><Pencil size={15} />Edit</button>
                      <button className="tp-btn primary" onClick={() => newTrip(g.id)}><Plus size={16} />Add trip</button>
                    </div>
                  </div>
                  <div className="tp-gmeta">
                    <span>{members.length} trip{members.length === 1 ? "" : "s"}</span>
                    <span>{money(cur, booked)} spent{gb ? ` of ${money(cur, gb)}` : ""}</span>
                    {gb > 0 && <Bar booked={booked} planned={planned} total={gb} />}
                  </div>
                  <div className="tp-gitems">
                    <div className="tp-gitems-head">
                      <h4>Schedule for this stay</h4>
                      <button className="tp-btn" onClick={() => addItem({ groupId: g.id, type: "school", date: g.start })}><Plus size={15} />Add class or item</button>
                    </div>
                    {groupItems.length === 0
                      ? <p className="tp-empty">Classes, housing and anything else that belongs to the whole stay and not one trip. Add them here.</p>
                      : groupItems.map((i) => <ItemRow key={i.id} item={i} showDate cur={cur} onClick={() => openItem(i, i.date)} />)}
                  </div>
                  {members.length === 0
                    ? <p className="tp-empty">No trips yet. Add the weekend trips you take during this stay.</p>
                    : <div className="tp-trips">{members.map(tripCard)}</div>}
                </section>
              );
            })}
            {(ungrouped.length > 0 || groups.length === 0) && (
              <section>
                {groups.length > 0 && <h4 style={{ margin: "6px 0 14px" }}>Other trips</h4>}
                <div className="tp-trips">{ungrouped.map(tripCard)}</div>
              </section>
            )}
          </>
        )}
      </div>
    );
  }
  const group = groups.find((g) => g.id === trip.groupId);

  const tripItems = data.items.filter((i) => i.tripId === trip.id);
  const tripExpenses = (data.expenses || []).filter((e) => e.tripId === trip.id).sort((a, b) => b.date.localeCompare(a.date));
  const spendOf = (e) => CONV(Number(e.amount) || 0, e.currency);
  const tripMisc = tripExpenses.reduce((a, e) => a + spendOf(e), 0);
  const expenseDate = today >= trip.start && today <= trip.end ? today : trip.start;
  const booked = sumBy(tripItems, "booked"), planned = sumBy(tripItems, "idea");
  const budget = budgetOf(trip);
  const spent = booked + tripMisc;
  const days = [];
  for (let d = trip.start; d <= trip.end && days.length < 45; d = addDays(d, 1)) days.push(d);
  const outside = tripItems.filter((i) => i.date && (lastDate(i) < trip.start || i.date > trip.end)).sort((a, b) => a.date.localeCompare(b.date));
  const unscheduled = tripItems.filter((i) => !i.date);
  const locs = tripLocs(trip);

  return (
    <div>
      <button className="tp-link" onClick={() => setTripId(null)}><ChevronLeft size={16} />All trips</button>
      <div className="tp-page-head" style={{ marginTop: 8 }}>
        <div>
          <h2><span className="tp-swatch big" style={{ background: trip.color }} />{trip.name}</h2>
          <p className="tp-sub">{fmtDate(trip.start)} to {fmtDate(trip.end)}, {tripStatus(trip, today).toLowerCase()}</p>
          {group && <p className="tp-sub"><Layers size={13} style={{ verticalAlign: -2, marginRight: 6 }} />Part of {group.name}</p>}
          {locs.length > 0 && (
            <div className="tp-places">
              {locs.map((l, i) => (
                <a key={i} className="tp-place-chip" href={mapsUrl(l.name, l.lat, l.lon)} target="_blank" rel="noopener noreferrer">
                  <MapPin size={13} />{l.name.split(", ")[0]}
                </a>
              ))}
            </div>
          )}
        </div>
        <div className="tp-actions" style={{ margin: 0 }}>
          <button className="tp-btn" onClick={() => editTrip(trip)}><Pencil size={15} />Edit</button>
          <button className="tp-btn primary" onClick={() => addItem({ tripId: trip.id })}><Plus size={16} />Add item</button>
        </div>
      </div>

      <div className="tp-stats">
        <div className="tp-stat"><span>Booked</span><b>{money(cur, booked)}</b></div>
        <div className="tp-stat"><span>Ideas, not booked</span><b>{money(cur, planned)}</b></div>
        <div className="tp-stat"><span>Misc. expenses</span><b>{money(cur, tripMisc)}</b></div>
        <div className="tp-stat"><span>{budget ? (spent > budget ? "Over budget by" : "Left in budget") : "Budget"}</span><b>{budget ? money(cur, Math.abs(budget - spent)) : "Not set"}</b></div>
      </div>
      {budget > 0 && <div style={{ margin: "14px 0 0" }}><Bar booked={spent} planned={planned} total={budget} /></div>}

      <div className="tp-subtabs" role="tablist">
        {[["itinerary", "Itinerary"], ["bookings", "Bookings"], ["expenses", "Misc. expenses"]].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {tab === "itinerary" ? (
        <div>
          {days.map((d, idx) => {
            const its = itemsOnDate(tripItems, d);
            return (
              <div className="tp-day" key={d}>
                <div className="tp-day-date">
                  <b>{fromISO(d).getDate()}</b>
                  <span>{fmtDate(d, { weekday: "short", month: "short" })}</span>
                  <span className="faint">Day {idx + 1}</span>
                </div>
                <div>
                  {its.length === 0 && <p className="tp-empty" style={{ margin: "4px 0 8px" }}>Nothing planned yet.</p>}
                  {its.map((i) => <ItemRow key={i.id} item={i} dayISO={d} cur={cur} onClick={() => openItem(i, d)} />)}
                  <button className="tp-link" onClick={() => addItem({ tripId: trip.id, date: d })}><Plus size={14} />Add to this day</button>
                </div>
              </div>
            );
          })}
          {outside.length > 0 && (
            <div className="tp-day">
              <div className="tp-day-date"><span>Outside trip dates</span></div>
              <div>{outside.map((i) => <ItemRow key={i.id} item={i} showDate cur={cur} onClick={() => openItem(i, i.date)} />)}</div>
            </div>
          )}
          <div className="tp-day">
            <div className="tp-day-date"><span>Ideas and unscheduled</span></div>
            <div>
              {unscheduled.length === 0 && <p className="tp-empty" style={{ margin: "4px 0 8px" }}>Restaurants to try, sights to see. Add them without a date.</p>}
              {unscheduled.map((i) => <ItemRow key={i.id} item={i} cur={cur} onClick={() => openItem(i)} />)}
              <button className="tp-link" onClick={() => addItem({ tripId: trip.id, status: "idea", type: "food" })}><Plus size={14} />Add an idea</button>
            </div>
          </div>
        </div>
      ) : tab === "bookings" ? (
        <div>
          {tripItems.length === 0 && <p className="tp-empty">Nothing booked for this trip yet.</p>}
          {Object.entries(TYPES).filter(([k]) => k !== "school").map(([k, v]) => {
            const its = tripItems.filter((i) => i.type === k).sort((a, b) => (a.date || "9").localeCompare(b.date || "9"));
            if (!its.length) return null;
            const I = v.icon;
            return (
              <div key={k} className="tp-group">
                <h4><I size={16} style={{ color: v.color }} />{v.label}s <span>{money(cur, sumBy(its, "booked"))} booked</span></h4>
                {its.map((i) => <ItemRow key={i.id} item={i} showDate cur={cur} onClick={() => openItem(i, i.date)} />)}
              </div>
            );
          })}
        </div>
      ) : (
        <div>
          <div className="tp-page-head" style={{ margin: "12px 0 14px" }}>
            <p className="tp-note" style={{ margin: 0 }}>Everyday purchases on this trip. They count toward its budget and your quarter budget.</p>
            <button className="tp-btn primary" onClick={() => onAddExpense({ tripId: trip.id, date: expenseDate })}><Plus size={16} />Add purchase</button>
          </div>
          <div className="tp-ecats">
            {Object.entries(EXPENSE_CATS).map(([k, v]) => {
              const total = tripExpenses.filter((e) => e.category === k).reduce((a, e) => a + spendOf(e), 0);
              return (
                <div key={k} className="tp-ecat static" style={{ "--c": v.color }}>
                  <span><i className="tp-dotmk" />{v.label}</span>
                  <b>{money(cur, total)}</b>
                </div>
              );
            })}
          </div>
          {tripExpenses.length === 0
            ? <p className="tp-empty">No purchases on this trip yet. Add food, souvenirs, a metro pass, anything that isn't a booking.</p>
            : tripExpenses.map((e) => <ExpenseRow key={e.id} e={e} cur={cur} onClick={() => onEditExpense(e)} />)}
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── budget ───────────────────────── */

function BudgetView({ data, goTrip, fxState, refreshRates, onAddExpense, onEditExpense }) {
  const cur = data.currency;
  const [catFilter, setCatFilter] = useState("");
  const expenses = data.expenses || [];
  const spend = (e) => CONV(Number(e.amount) || 0, e.currency);
  const miscTotal = expenses.reduce((a, e) => a + spend(e), 0);
  const shown = expenses.filter((e) => !catFilter || e.category === catFilter)
    .sort((a, b) => b.date.localeCompare(a.date));
  data.trips.forEach((t) => budgetOf(t));
  (data.groups || []).forEach((g) => budgetOf(g));
  const costed = data.items.filter((i) => i.type !== "school");
  const booked = sumBy(costed, "booked"), planned = sumBy(costed, "idea");
  const spent = booked + miscTotal;
  const qb = CONV(Number(data.quarterBudget) || 0, data.quarterCurrency);
  const byType = Object.entries(TYPES).filter(([k]) => k !== "school")
    .map(([k, v]) => ({ k, v, b: sumBy(costed.filter((i) => i.type === k), "booked"), p: sumBy(costed.filter((i) => i.type === k), "idea") }))
    .filter((r) => r.b || r.p);
  const byCat = Object.entries(EXPENSE_CATS)
    .map(([k, v]) => ({ k: "x-" + k, v: { ...v, label: `${v.label} purchases` }, b: expenses.filter((e) => e.category === k).reduce((a, e) => a + spend(e), 0), p: 0 }))
    .filter((r) => r.b);
  const rows = [...byType, ...byCat];
  const maxType = Math.max(...rows.map((r) => r.b + r.p), 1);

  return (
    <div>
      <div className="tp-page-head"><h2>Budget</h2></div>
      <div className="tp-stats">
        <div className="tp-stat"><span>Booked so far</span><b>{money(cur, booked)}</b></div>
        <div className="tp-stat"><span>Ideas, not booked</span><b>{money(cur, planned)}</b></div>
        <div className="tp-stat"><span>Miscellaneous</span><b>{money(cur, miscTotal)}</b></div>
        <div className="tp-stat"><span>{qb ? (spent > qb ? "Over quarter budget by" : "Left this quarter") : "Quarter budget"}</span><b>{qb ? money(cur, Math.abs(qb - spent)) : "Not set"}</b></div>
      </div>
      {qb > 0 && <div style={{ margin: "14px 0 0" }}><Bar booked={spent} planned={planned} total={qb} /></div>}
      {!qb && <p className="tp-note">Set a quarter budget in Settings to see how much is left.</p>}
      {usedCurrencies(data).some((c) => c !== cur) && (
        <p className="tp-note">
          Everything is converted to {cur}{data.fx ? ` using rates from ${data.fx.date}` : ", but no exchange rates are loaded yet"}.{" "}
          <button className="tp-link" disabled={fxState.busy} onClick={() => refreshRates(false)}>{fxState.busy ? "Updating…" : "Refresh rates"}</button>
          {CONV_MISSING.size > 0 && <> No rate for {[...CONV_MISSING].join(", ")} yet, so those amounts are counted at face value. {IN_CLAUDE && <><button className="tp-link" onClick={() => refreshRates(true)}>Try a Claude lookup</button>, or </>}{IN_CLAUDE ? "type" : "Type"} your own rate in Settings.</>}
        </p>
      )}

      <div className="tp-two">
        <div className="tp-block">
          <h4>Where the money goes</h4>
          {rows.length === 0 && <p className="tp-empty">Add costs to bookings or log purchases and they will be totaled here.</p>}
          {rows.map(({ k, v, b, p }) => (
            <div className="tp-cat" key={k}>
              <span className="tp-cat-name">{v.icon ? <v.icon size={15} style={{ color: v.color }} /> : <i className="tp-dotmk" style={{ "--c": v.color }} />}{v.label}</span>
              <div className="tp-bar"><i style={{ width: `${(b / maxType) * 100}%`, background: v.color }} /><i className="planned" style={{ width: `${(p / maxType) * 100}%` }} /></div>
              <span className="tp-cat-amt">{money(cur, b)}</span>
            </div>
          ))}
          <p className="tp-note">Solid is booked or spent. Striped is ideas you haven't booked.</p>
        </div>

        <div className="tp-block">
          <h4>By trip</h4>
          {data.trips.length === 0 && <p className="tp-empty">Your trips will appear here.</p>}
          {[...data.trips].sort((a, b) => a.start.localeCompare(b.start)).map((t) => {
            const its = data.items.filter((i) => i.tripId === t.id);
            const b = sumBy(its, "booked") + miscOfTrips(data, [t.id]), p = sumBy(its, "idea");
            return (
              <button className="tp-bytrip" key={t.id} onClick={() => goTrip(t.id)}>
                <span className="tp-bytrip-top">
                  <span><span className="tp-swatch" style={{ background: t.color }} />{t.name}</span>
                  <b>{money(cur, b)}{budgetOf(t) > 0 ? ` / ${money(cur, budgetOf(t))}` : ""}</b>
                </span>
                <Bar booked={b} planned={p} total={budgetOf(t)} />
              </button>
            );
          })}
        </div>
      </div>

      <div className="tp-block" style={{ marginTop: 40 }}>
        <div className="tp-page-head" style={{ margin: "0 0 6px" }}>
          <h3>Miscellaneous expenses</h3>
          <button className="tp-btn primary" onClick={() => onAddExpense()}><Plus size={16} />Add purchase</button>
        </div>
        <p className="tp-note" style={{ marginTop: 0, marginBottom: 16 }}>Everyday purchases live here, including the ones from your trips. Pick a trip when you add one and it also shows in that trip's Misc. expenses tab. Every purchase counts toward your quarter budget, and trip purchases also count toward that trip's budget.</p>
        <div className="tp-ecats">
          {Object.entries(EXPENSE_CATS).map(([k, v]) => {
            const total = expenses.filter((e) => e.category === k).reduce((a, e) => a + spend(e), 0);
            return (
              <button key={k} className={"tp-ecat" + (catFilter === k ? " on" : "")} style={{ "--c": v.color }}
                aria-pressed={catFilter === k} onClick={() => setCatFilter((f) => (f === k ? "" : k))}>
                <span><i className="tp-dotmk" />{v.label}</span>
                <b>{money(cur, total)}</b>
              </button>
            );
          })}
        </div>
        {expenses.length === 0 ? (
          <p className="tp-empty">No purchases yet. Add groceries, souvenirs, a SIM card, anything that isn't a booking.</p>
        ) : shown.length === 0 ? (
          <p className="tp-empty">Nothing in {EXPENSE_CATS[catFilter].label} yet.</p>
        ) : shown.map((e) => <ExpenseRow key={e.id} e={e} cur={cur} trip={data.trips.find((t) => t.id === e.tripId)} showTrip onClick={() => onEditExpense(e)} />)}
      </div>
    </div>
  );
}

/* ───────────────────────── settings ───────────────────────── */

function SettingsView({ data, setData, theme, fxState, refreshRates }) {
  const cur = data.currency;
  const others = usedCurrencies(data).filter((c) => c !== cur);
  const [confirmClear, setConfirmClear] = useState(false);
  const [email, setEmail] = useState("");
  const [imported, setImported] = useState(false);
  useEffect(() => {
    if (cloudEnabled) supabase.auth.getSession().then(({ data: d }) => setEmail((d.session && d.session.user && d.session.user.email) || ""));
  }, []);
  const localRaw = (() => { try { return window.localStorage.getItem(KEY); } catch (e) { return null; } })();
  const importLocal = () => {
    try {
      const d = JSON.parse(localRaw);
      setData({ ...EMPTY, ...d, currency: normCur(d.currency) });
      window.localStorage.removeItem(KEY);
      setImported(true);
    } catch (e) { /* ignore unreadable local data */ }
  };
  return (
    <div className="tp-settings">
      <div className="tp-page-head"><h2>Settings</h2></div>

      <div className="tp-block">
        <h4>Appearance</h4>
        <div className="tp-themes" role="radiogroup" aria-label="Theme">
          {[["light", "Light", Sun], ["dark", "Dark", Moon]].map(([k, l, I]) => (
            <button key={k} role="radio" aria-checked={theme === k} className={"tp-theme" + (theme === k ? " on" : "")}
              onClick={() => setData((d) => ({ ...d, theme: k }))}>
              <span className={"tp-theme-preview " + k}>
                <i /><b /><b className="short" />
              </span>
              <span className="tp-theme-label"><I size={15} />{l}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="tp-block">
        <h4>Currency</h4>
        <div className="tp-form" style={{ maxWidth: 460 }}>
          <Field label="Main currency (totals are shown in this)">
            <select value={cur} onChange={(e) => setData((d) => ({ ...d, currency: e.target.value }))}>
              {(CURRENCY_LIST.some(([c]) => c === cur) ? CURRENCY_LIST : [[cur, cur], ...CURRENCY_LIST]).map(([c, n]) => <option key={c} value={c}>{c}, {n}</option>)}
            </select>
          </Field>
          <div className="tp-field"><span>Quarter budget</span>
            <MoneyInput amount={data.quarterBudget} currency={data.quarterCurrency || cur}
              onAmount={(v) => setData((d) => ({ ...d, quarterBudget: v }))} onCurrency={(v) => setData((d) => ({ ...d, quarterCurrency: v }))} />
          </div>
        </div>
        <p className="tp-note">Each cost and budget keeps the currency you entered it in. Only the totals are converted to your main currency.</p>
      </div>

      <div className="tp-block">
        <h4>Exchange rates</h4>
        {others.length === 0 ? (
          <p className="tp-note" style={{ marginTop: 0 }}>Everything is in {cur} right now, so there is nothing to convert. Pick another currency on a cost or budget and its rate will show up here.</p>
        ) : (
          <>
            <div className="tp-rates">
              {others.map((code) => {
                const auto = rateFromFx(data.fx, code, cur);
                return (
                  <div className="tp-rate" key={code}>
                    <span>1 {code} =</span>
                    <b>{auto ? `${auto.toFixed(4)} ${cur}` : "no rate yet"}</b>
                    <input type="number" min="0" step="0.0001" placeholder="Your own rate" aria-label={`Your own rate for ${code}`}
                      value={(data.manualRates || {})[code] || ""}
                      onChange={(e) => setData((d) => ({ ...d, manualRates: { ...(d.manualRates || {}), [code]: e.target.value } }))} />
                  </div>
                );
              })}
            </div>
            <p className="tp-note">{data.fx ? `Live rates from ${data.fx.date}, ${data.fx.source}.` : "No live rates loaded yet."} A rate you type in overrides the live one.</p>
          </>
        )}
        <div className="tp-actions" style={{ justifyContent: "flex-start", marginTop: 14 }}>
          <button className="tp-btn" disabled={fxState.busy} onClick={() => refreshRates(false)}>{fxState.busy ? "Updating…" : "Refresh rates"}</button>
          {fxState.error && IN_CLAUDE && <button className="tp-btn" onClick={() => refreshRates(true)}>Try a Claude lookup</button>}
        </div>
        {fxState.error && <p className="tp-err">{fxState.error}</p>}
      </div>

      {cloudEnabled && (
        <div className="tp-block">
          <h4>Account</h4>
          <p className="tp-note" style={{ marginTop: 0 }}>{email ? `Signed in as ${email}. ` : "Signed in. "}Your trips are saved to your account, so they follow you to any device you sign in on.</p>
          {localRaw && !imported && (
            <>
              <p className="tp-note">This browser has trips saved from before you had an account. Importing replaces what's in your account with them.</p>
              <button className="tp-btn" onClick={importLocal}>Import trips from this browser</button>
            </>
          )}
          {imported && <p className="tp-note">Imported. Your trips are now in your account.</p>}
          <div className="tp-actions" style={{ justifyContent: "flex-start" }}>
            <button className="tp-btn" onClick={() => supabase.auth.signOut()}>Sign out</button>
          </div>
        </div>
      )}

      <div className="tp-block">
        <h4>Your data</h4>
        <p className="tp-note" style={{ marginTop: 0 }}>Everything is saved in this app, on your account. Resetting erases all trips and items.</p>
        <div className="tp-actions" style={{ justifyContent: "flex-start" }}>
          {confirmClear
            ? <><button className="tp-btn danger" onClick={() => { setData({ ...EMPTY, theme, currency: cur }); setConfirmClear(false); }}>Yes, erase all trips and items</button>
                <button className="tp-btn" onClick={() => setConfirmClear(false)}>Keep my data</button></>
            : <button className="tp-btn danger" onClick={() => setConfirmClear(true)}>Reset everything</button>}
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────── app ───────────────────────── */

export default function TripPlanner() {
  const [data, setData] = useState(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [canSave, setCanSave] = useState(true);
  const [saveState, setSaveState] = useState("");
  const [view, setView] = useState("home");
  const [tripId, setTripId] = useState(null);
  const [editor, setEditor] = useState(null);
  const [tripEditor, setTripEditor] = useState(null);
  const [groupEditor, setGroupEditor] = useState(null);
  const [expenseEditor, setExpenseEditor] = useState(null);
  const [fxState, setFxState] = useState({ busy: false, error: "" });
  const dataRef = useRef(data);
  dataRef.current = data;
  const fxAttempt = useRef("");

  // amounts keep their own currency; this converts them to the main one for totals
  CONV_MISSING.clear();
  CONV = makeConv(data.currency, data.fx, data.manualRates);
  const usedKey = usedCurrencies(data).join(",");
  const usedColors = [...new Set([...data.trips.map((t) => t.color), ...(data.groups || []).map((g) => g.color)])];

  const refreshRates = async (viaClaude = false) => {
    const d = dataRef.current;
    const main = d.currency;
    setFxState({ busy: true, error: "" });
    try {
      const fx = viaClaude ? await fetchRatesClaude(main, usedCurrencies(d).filter((c) => c !== main)) : await fetchRates(main);
      setData((cur) => ({ ...cur, fx }));
      setFxState({ busy: false, error: "" });
    } catch (e) {
      setFxState({ busy: false, error: viaClaude ? "That didn't work either. You can type your own rates in Settings, under Exchange rates." : "Live rates aren't reachable from here. You can type your own rates above." });
    }
  };

  const theme = data.theme || (typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

  useEffect(() => {
    (async () => {
      try {
        const r = await store.get(KEY);
        const d = { ...EMPTY, ...JSON.parse(r.value) };
        const main = normCur(d.currency);
        d.currency = main;
        // older plans stored a symbol; stamp every amount with the currency it was entered in
        d.items = d.items.map((i) => (i.currency ? i : { ...i, currency: main }));
        const stamp = (o) => (o.budgetCurrency || o.budget === "" || o.budget == null ? o : { ...o, budgetCurrency: main });
        d.trips = d.trips.map(stamp);
        d.groups = (d.groups || []).map(stamp);
        if (d.quarterBudget && !d.quarterCurrency) d.quarterCurrency = main;
        setData(d);
      } catch (e) {
        if (e && e.code === "read_failed") setCanSave(false);
      }
      setLoaded(true);
    })();
  }, []);

  // fetch rates automatically (once per combination) when you use more than one currency
  useEffect(() => {
    if (!loaded) return;
    const d = dataRef.current;
    const main = d.currency;
    const need = usedCurrencies(d).filter((c) => c !== main);
    if (!need.length) return;
    const fx = d.fx;
    const manual = d.manualRates || {};
    const have = fx && fx.rates && [...need, main].every((c) => c === fx.base || fx.rates[c] || Number(manual[c]) > 0);
    const fresh = fx && fx.fetchedAt && Date.now() - fx.fetchedAt < 12 * 3600 * 1000;
    if (have && fresh) return;
    const key = `${main}|${need.join(",")}`;
    if (fxAttempt.current === key) return;
    fxAttempt.current = key;
    refreshRates(false);
  }, [loaded, usedKey, data.currency]);

  useEffect(() => {
    if (!loaded || !canSave) return;
    setSaveState("Saving…");
    const t = setTimeout(async () => {
      try {
        const r = await store.set(KEY, JSON.stringify(data));
        setSaveState(r ? "Saved" : "Couldn't save");
      } catch (e) { setSaveState("Couldn't save"); }
    }, 400);
    return () => clearTimeout(t);
  }, [data, loaded, canSave]);

  const openItem = (item, occ) => setEditor(occ && isRec(item) ? { ...item, _occ: occ } : item);
  const addItem = (o = {}) => {
    const trip = o.tripId === undefined && !o.groupId && o.date ? data.trips.find((t) => t.start <= o.date && o.date <= t.end) : null;
    setEditor(blankItem({ tripId: trip ? trip.id : "", currency: data.currency, ...o }));
  };
  const saveItem = (it) => {
    setData((d) => ({ ...d, items: d.items.some((x) => x.id === it.id) ? d.items.map((x) => (x.id === it.id ? it : x)) : [...d.items, it] }));
    setEditor(null);
  };
  const deleteItem = (id) => { setData((d) => ({ ...d, items: d.items.filter((x) => x.id !== id) })); setEditor(null); };
  const saveTrip = (t) => {
    const isNew = !data.trips.some((x) => x.id === t.id);
    setData((d) => ({ ...d, trips: isNew ? [...d.trips, t] : d.trips.map((x) => (x.id === t.id ? t : x)) }));
    setTripEditor(null);
    setView("trips");
    setTripId(t.id);
  };
  const deleteTrip = (id) => {
    setData((d) => ({ ...d, trips: d.trips.filter((t) => t.id !== id), items: d.items.filter((i) => i.tripId !== id), expenses: (d.expenses || []).map((e) => (e.tripId === id ? { ...e, tripId: "" } : e)) }));
    setTripEditor(null);
    setTripId(null);
  };
  const newTrip = (groupId) => setTripEditor({
    name: "", destination: "", locations: [], start: "", end: "", budget: "", groupId: typeof groupId === "string" ? groupId : "",
    color: TRIP_COLORS[data.trips.length % TRIP_COLORS.length],
  });
  const newGroup = () => setGroupEditor({ name: "", place: null, start: "", end: "", budget: "", color: TRIP_COLORS[(data.groups || []).length % TRIP_COLORS.length] });
  const saveGroup = (g) => {
    setData((d) => ({ ...d, groups: (d.groups || []).some((x) => x.id === g.id) ? d.groups.map((x) => (x.id === g.id ? g : x)) : [...(d.groups || []), g] }));
    setGroupEditor(null);
    setView("trips");
    setTripId(null);
  };
  const deleteGroup = (id) => {
    setData((d) => ({ ...d, groups: (d.groups || []).filter((g) => g.id !== id), trips: d.trips.map((t) => (t.groupId === id ? { ...t, groupId: "" } : t)), items: d.items.map((i) => (i.groupId === id ? { ...i, groupId: "" } : i)) }));
    setGroupEditor(null);
  };
  const goTrips = () => { setView("trips"); setTripId(null); };
  const newExpense = (o = {}) => setExpenseEditor({
    category: "food", title: "", amount: "", currency: data.currency, notes: "",
    date: typeof o.date === "string" ? o.date : todayISO(), tripId: typeof o.tripId === "string" ? o.tripId : "",
  });
  const saveExpense = (x) => {
    setData((d) => ({ ...d, expenses: (d.expenses || []).some((e) => e.id === x.id) ? d.expenses.map((e) => (e.id === x.id ? x : e)) : [...(d.expenses || []), x] }));
    setExpenseEditor(null);
  };
  const deleteExpense = (id) => { setData((d) => ({ ...d, expenses: (d.expenses || []).filter((e) => e.id !== id) })); setExpenseEditor(null); };
  const goTrip = (id) => { setView("trips"); setTripId(id); };
  const loadSample = (go = true) => {
    const s = sampleData(data.currency);
    setData((d) => ({ ...d, trips: [...d.trips, s.trip], items: [...d.items, ...s.items] }));
    if (go === true) goTrip(s.trip.id);
  };

  const tabs = [["home", "Home", GlobeIcon], ["calendar", "Calendar", CalendarDays], ["trips", "Trips", MapIcon], ["budget", "Budget", Wallet], ["settings", "Settings", SettingsIcon]];

  return (
    <div className={"tp " + theme}>
      <style>{CSS}</style>
      <header className="tp-head">
        <button className="tp-brand" onClick={() => setView("home")} aria-label="Trip Tracker home"><i />Trip Tracker</button>
        <nav className="tp-tabs" aria-label="Sections">
          {tabs.map(([k, l, I]) => (
            <button key={k} className={view === k ? "on" : ""} aria-current={view === k ? "page" : undefined}
              onClick={() => { setView(k); if (k === "trips") setTripId(null); }}><I size={16} /><span>{l}</span></button>
          ))}
        </nav>
        <div className="tp-head-right">
          <span className="tp-save" aria-live="polite">{saveState}</span>
          <button className="tp-btn primary round big" aria-label="Add item" onClick={() => addItem(view === "trips" && tripId ? { tripId } : {})}><Plus size={20} /></button>
        </div>
      </header>

      <main className="tp-main">
        {!canSave && <p className="tp-warn" role="alert">Your saved plans couldn't be read, so changes won't be saved this session. Reload to try again.</p>}
        {!loaded ? <p className="tp-empty">Loading your plans…</p> : <>
          {view === "home" && <HomeView data={data} setData={setData} goTrip={goTrip} goTrips={goTrips} newTrip={newTrip} loadSample={loadSample} theme={theme} />}
          {view === "calendar" && <CalendarView data={data} setData={setData} openItem={openItem} addItem={addItem} goTrip={goTrip} />}
          {view === "trips" && <TripsView data={data} tripId={tripId} setTripId={setTripId} openItem={openItem} addItem={addItem}
            editTrip={setTripEditor} newTrip={newTrip} editGroup={setGroupEditor} newGroup={newGroup} loadSample={loadSample} onAddExpense={newExpense} onEditExpense={setExpenseEditor} />}
          {view === "budget" && <BudgetView data={data} goTrip={goTrip} fxState={fxState} refreshRates={refreshRates} onAddExpense={newExpense} onEditExpense={setExpenseEditor} />}
          {view === "settings" && <SettingsView data={data} setData={setData} theme={theme} fxState={fxState} refreshRates={refreshRates} />}
        </>}
      </main>

      {editor && <ItemForm key={(editor.id || "new") + (editor._occ || "") + (editor.time || "") + (editor.date || "")} initial={editor} trips={data.trips} groups={data.groups || []} cur={data.currency}
        onSave={saveItem} onDelete={deleteItem} onClose={() => setEditor(null)} />}
      {expenseEditor && <ExpenseForm key={expenseEditor.id || "new"} initial={expenseEditor} cur={data.currency} trips={data.trips}
        onSave={saveExpense} onDelete={deleteExpense} onClose={() => setExpenseEditor(null)} />}
      {groupEditor && <GroupForm key={groupEditor.id || "new"} initial={groupEditor} cur={data.currency} usedColors={usedColors}
        tripCount={data.trips.filter((t) => t.groupId === groupEditor.id).length}
        onSave={saveGroup} onDelete={deleteGroup} onClose={() => setGroupEditor(null)} />}
      {tripEditor && <TripForm key={tripEditor.id || "new"} initial={tripEditor} cur={data.currency} groups={data.groups || []} usedColors={usedColors}
        itemCount={data.items.filter((i) => i.tripId === tripEditor.id).length}
        onSave={saveTrip} onDelete={deleteTrip} onClose={() => setTripEditor(null)} />}
    </div>
  );
}

/* ───────────────────────── styles ───────────────────────── */

const CSS = `
.tp{--dawn:linear-gradient(135deg,#FFB27A 0%,#FF7A90 52%,#A98BFF 100%);--danger:#D6402F;
  font-family:ui-rounded,"SF Pro Rounded","Nunito Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;
  color:var(--ink);background:var(--bg);min-height:100vh;font-size:15px;line-height:1.45;-webkit-font-smoothing:antialiased}
/* light: eggshell */
.tp.light{color-scheme:light;--bg:#F6F3EA;--surface:#ECE8DB;--surface2:#FCFBF7;--ink:#2A2924;--muted:#76736A;--faint:#A9A598;--line:#E1DCCD;
  --accent:#E2506F;--stripe-a:#C7C2B1;--stripe-b:#E3DFD1;--band:80%;--gband:34%}
/* dark: soft grey, not black */
.tp.dark{color-scheme:dark;--bg:#242427;--surface:#2F2F33;--surface2:#3B3B40;--ink:#F0F0F3;--muted:#A2A2AB;--faint:#6C6C75;--line:#38383D;
  --accent:#FF7A90;--stripe-a:#55555D;--stripe-b:#38383E;--band:42%;--gband:20%}
.tp *{box-sizing:border-box}
.tp button{font:inherit;color:inherit;cursor:pointer}
.tp h1,.tp h2,.tp h3,.tp h4{margin:0;font-weight:600;letter-spacing:-.01em}
.tp h2{font-size:30px;font-weight:300;letter-spacing:-.02em}
.tp h3{font-size:20px}
.tp h4{font-size:14px;color:var(--muted);font-weight:600;margin-bottom:10px}
.tp p{margin:0}
.tp :focus-visible{outline:2px solid var(--accent);outline-offset:2px}

/* header */
.tp-head{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px 20px;padding:18px 28px}
.tp-brand{display:flex;align-items:center;gap:10px;font-weight:600;font-size:17px;letter-spacing:-.01em;background:none;border:0;padding:0;color:inherit;cursor:pointer;font-family:inherit}
.tp-brand i{width:18px;height:18px;border-radius:50%;background:var(--dawn)}
.tp-tabs,.tp-switch{display:flex;gap:2px;background:var(--surface);padding:4px;border-radius:999px}
.tp-tabs button,.tp-switch button{background:none;border:0;color:var(--muted);padding:7px 16px;display:inline-flex;align-items:center;gap:7px;border-radius:999px;font-weight:600;font-size:14px}
.tp-switch button{padding:6px 13px;font-size:13.5px}
.tp-tabs button.on,.tp-switch button.on{background:var(--surface2);color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.12)}
.tp-head-right{display:flex;justify-content:flex-end;align-items:center;gap:14px}
.tp-save{font-size:12.5px;color:var(--faint)}
.tp-main{max-width:1160px;margin:0 auto;padding:12px 28px 80px}

/* buttons */
.tp-btn{border:0;background:var(--surface);border-radius:999px;padding:8px 16px;font-weight:600;font-size:14px;display:inline-flex;gap:6px;align-items:center;justify-content:center;color:var(--ink)}
.tp-btn:hover{filter:brightness(.96)}
.tp-btn.round{width:36px;height:36px;padding:0}
.tp-btn.big{width:44px;height:44px}
.tp-btn.primary{background:var(--dawn);color:#fff}
.tp-btn.primary:hover{filter:brightness(1.06)}
.tp-btn.danger{color:var(--danger)}
.tp-link{background:none;border:0;color:var(--accent);font-weight:600;padding:4px 0;display:inline-flex;align-items:center;gap:6px;text-align:left;text-decoration:none;font-size:14px}
.tp-link:hover{text-decoration:underline}
.tp-warn{background:var(--surface);border-radius:14px;color:var(--danger);padding:12px 16px;margin-bottom:12px}
.tp-empty{color:var(--muted);margin:8px 0}
.tp-note{color:var(--muted);font-size:13px;margin:12px 0 0}
.tp-err{color:var(--danger);font-weight:600;margin:14px 0 0}
.tp-sub{color:var(--muted);margin-top:4px}
.tp-swatch{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:8px;box-shadow:inset 0 0 0 1px rgba(0,0,0,.12)}
.tp-swatch.big{width:16px;height:16px;margin-right:12px;vertical-align:2px}
.tp-page-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin:8px 0 22px}
.tp-blank{text-align:center;padding:64px 20px}
.tp-blank p{color:var(--muted);max-width:420px;margin:8px auto 20px}
.tp-block{margin-bottom:34px}
.tp-places{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.tp-place-chip{display:inline-flex;align-items:center;gap:5px;background:var(--surface);color:var(--ink);text-decoration:none;font-weight:600;font-size:13.5px;padding:4px 12px 4px 9px;border-radius:999px}
.tp-place-chip:hover{filter:brightness(.95)}
.tp-place-chip svg{color:var(--accent)}

/* calendar chrome */
.tp-cal-wrap{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:44px;align-items:start}
.tp-cal-wrap.single{grid-template-columns:minmax(0,1fr)}
.tp-cal-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px 16px;margin-bottom:14px}
.tp-cal-head h2{font-size:36px}
.tp-cal-head h2 span{color:var(--faint);margin-left:12px}
.tp-cal-nav{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.tp-legend{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin:0 0 16px}
.tp-leg{display:inline-flex;align-items:center;gap:7px;border:0;background:var(--surface);border-radius:999px;padding:4px 12px 4px 10px;font-size:13px;font-weight:600;color:var(--ink)}
.tp-leg i{width:9px;height:9px;border-radius:50%;background:var(--c)}
.tp-leg.off{background:transparent;color:var(--faint);box-shadow:inset 0 0 0 1.5px var(--line);text-decoration:line-through}
.tp-leg.off i{background:transparent;box-shadow:inset 0 0 0 1.5px var(--faint)}

/* month */
.tp-dow{display:grid;grid-template-columns:repeat(7,1fr);font-size:12.5px;font-weight:600;color:var(--faint);padding-bottom:6px}
.tp-dow span{padding:0 8px}
.tp-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));row-gap:6px}
.tp-cell{min-height:100px;border:0;background:transparent;text-align:left;padding:6px 0 8px;display:flex;flex-direction:column;gap:3px;min-width:0;border-radius:0}
.tp-cell:hover{background:var(--surface)}
.tp-cell.out{opacity:.4}
.tp-cell-top{display:flex;align-items:center;justify-content:space-between;gap:4px;padding:0 6px;min-height:26px}
.tp-num{display:grid;place-items:center;min-width:26px;height:26px;padding:0 4px;border-radius:13px;font-size:14px;font-weight:500}
.tp-num.mini{min-width:24px;height:24px;font-size:12.5px;border-radius:12px}
.tp-num.big{min-width:36px;height:36px;font-size:19px;font-weight:400;border-radius:18px}
.tp-cell.wknd .tp-num{color:var(--muted)}
.tp-num.today{color:var(--accent);font-weight:700}
.tp-num.sel{background:var(--dawn);color:#fff!important;font-weight:700}
.tp-trip-label{font-size:11px;font-weight:600;color:var(--ink);opacity:.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tp-chip{display:flex;align-items:center;gap:5px;margin:0 8px;font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--ink)}
.tp-chip .tp-dot{flex:none}
.tp-more{display:block;margin:0 8px;font-size:11.5px;color:var(--muted)}
.tp-dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--c)}
.tp-dots{display:none;gap:3px;padding:0 8px;flex-wrap:wrap}
.tp-side{margin-bottom:32px}
.tp-side-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px}
.tp-side-head h3{font-size:26px;font-weight:300}
.tp-side-head p{color:var(--muted);font-size:14px}

/* year */
.tp-year{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:26px 30px}
.tp-mini-title{background:none;border:0;padding:0 0 6px 4px;font-size:16px;font-weight:600}
.tp-mini-title:hover{color:var(--accent)}
.tp-mini-grid{display:grid;grid-template-columns:repeat(7,1fr);row-gap:2px}
.tp-mini-dow{text-align:center;font-size:11px;font-weight:600;color:var(--faint);padding-bottom:2px}
.tp-mini-cell{border:0;background:none;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;padding:2px 0;min-height:38px;border-radius:10px}
.tp-mini-cell:hover{background:var(--surface)}
.tp-mini-dots{display:flex;gap:2px;height:5px;margin-top:1px}
.tp-mini-dots i{width:5px;height:5px;border-radius:50%}

/* day & week */
.tp-tg-scroll{overflow-x:auto;padding-bottom:6px}
.tp-tg{min-width:calc(56px + var(--n)*98px)}
.tp-tg.single{min-width:0}
.tp-tg-row{display:grid;grid-template-columns:56px repeat(var(--n),minmax(0,1fr))}
.tp-tg-h{position:relative;display:flex;flex-direction:column;align-items:center;padding:6px 4px 8px;border-radius:18px 18px 0 0;margin:0 1px;min-width:0}
.tp-tg-hbtn{background:none;border:0;display:flex;flex-direction:column;align-items:center;gap:2px;font-size:12.5px;font-weight:600;color:var(--muted)}
.tp-tg-h .tp-trip-label{max-width:100%;margin-top:2px}
.tp-tg-add{position:absolute;top:6px;right:6px;width:24px;height:24px;border-radius:50%;border:0;background:var(--surface);display:grid;place-items:center;opacity:.55}
.tp-tg-add:hover,.tp-tg-add:focus-visible{opacity:1}
.tp-tg-allday>div{display:flex;flex-direction:column;gap:3px;padding:4px 2px;border-left:1px solid var(--line);min-width:0}
.tp-tg-label{font-size:11px;color:var(--faint);text-align:right;padding:8px 8px 0 0}
.tp-ad{display:flex;align-items:center;gap:5px;border:0;background:color-mix(in srgb,var(--c) 18%,var(--surface));border-radius:8px;padding:3px 7px;font-size:12px;text-align:left;min-width:0;box-shadow:inset 3px 0 0 var(--c)}
.tp-ad svg{color:var(--c);flex:none}
.tp-ad span{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tp-ad em{font-style:normal;color:var(--muted);font-size:11px;white-space:nowrap;margin-left:auto}
.tp-tg-body{position:relative;border-top:1px solid var(--line)}
.tp-tg-gutter{position:relative}
.tp-tg-gutter span{position:absolute;right:8px;transform:translateY(-50%);font-size:11px;color:var(--faint);background:var(--bg);padding:0 2px}
.tp-tg-gutter span:first-child{transform:translateY(2px)}
.tp-tg-col{position:relative;border-left:1px solid var(--line);cursor:cell;
  background-image:repeating-linear-gradient(to bottom,transparent 0,transparent calc(var(--hour) - 1px),var(--line) calc(var(--hour) - 1px),var(--line) var(--hour))}
.tp-blk{position:absolute;border:0;text-align:left;border-radius:10px;padding:4px 7px;background:color-mix(in srgb,var(--c) 22%,var(--surface2));box-shadow:inset 3px 0 0 var(--c);overflow:hidden;font-size:12px;line-height:1.25;color:var(--ink);cursor:pointer}
.tp-blk b{display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tp-blk span{display:block;color:var(--muted);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tp-tg.single .tp-tg-h{flex-direction:row;justify-content:flex-start;gap:12px;padding-left:12px}

/* rows */
.tp-row{display:flex;align-items:flex-start;gap:12px;width:100%;text-align:left;background:var(--surface);border:0;border-radius:16px;padding:12px 14px;margin-bottom:8px;box-shadow:inset 3px 0 0 var(--c)}
.tp-row:hover{filter:brightness(.97)}
.tp-row-icon{color:var(--c);margin-top:2px;flex:none;display:flex}
.tp-row-main{flex:1;min-width:0;display:block}
.tp-row-title{display:block;font-weight:600}
.tp-row-meta{display:flex;flex-wrap:wrap;gap:1px 12px;color:var(--muted);font-size:13px;margin-top:1px}
.tp-row-meta>span{display:inline-flex;align-items:center;gap:4px}
.tp-trip-tag i{width:9px;height:9px;border-radius:50%;display:inline-block;box-shadow:inset 0 0 0 1px rgba(0,0,0,.12)}
.tp-row-side{display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex:none}
.tp-cost{font-weight:600;font-size:14px}
.tp-conf{font-size:11.5px;font-weight:600;color:var(--muted);background:var(--bg);border-radius:6px;padding:1px 7px;letter-spacing:.03em}
.tp-badge{font-style:normal;font-size:11.5px;font-weight:600;margin-left:8px;padding:1px 8px;border-radius:999px;background:var(--bg);color:var(--accent)}

/* trips */
.tp-trips{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:16px}
.tp-trip{display:flex;flex-direction:column;gap:7px;text-align:left;background:var(--surface);border:0;border-radius:22px;padding:20px 22px}
.tp-trip:hover{filter:brightness(.97)}
.tp-trip-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.tp-trip-name{display:inline-flex;align-items:center;gap:10px;font-size:20px;font-weight:600;letter-spacing:-.01em}
.tp-trip-name i{width:14px;height:14px;border-radius:50%;flex:none;box-shadow:inset 0 0 0 1px rgba(0,0,0,.12)}
.tp-trip-sub{color:var(--muted);font-size:13.5px;display:block}
.tp-trip-foot{display:flex;justify-content:space-between;font-size:13px;font-weight:600;margin-top:2px}
.tp-pill{font-size:12px;font-weight:600;padding:2px 10px;border-radius:999px;background:var(--bg);color:var(--muted);white-space:nowrap}
.tp-pill.now{background:var(--dawn);color:#fff}
.tp-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px 28px}
.tp-stat span{display:block;color:var(--muted);font-size:13px}
.tp-stat b{font-size:34px;font-weight:300;letter-spacing:-.02em}
.tp-bar{height:6px;border-radius:3px;background:var(--surface);overflow:hidden;display:flex;flex:1}
.tp-bar i{display:block;height:100%}
.tp-bar i.booked{background:var(--dawn)}
.tp-bar i.over{background:var(--danger)}
.tp-bar i.planned{background:repeating-linear-gradient(45deg,var(--stripe-a) 0 3px,var(--stripe-b) 3px 6px)}
.tp-subtabs{display:flex;gap:22px;margin:26px 0 6px}
.tp-subtabs button{background:none;border:0;padding:6px 0;font-weight:600;color:var(--faint);border-bottom:2px solid transparent}
.tp-subtabs button.on{color:var(--ink);border-bottom-color:var(--accent)}
.tp-day{display:grid;grid-template-columns:96px minmax(0,1fr);gap:20px;padding:18px 0}
.tp-day+.tp-day{border-top:1px solid var(--line)}
.tp-day-date{display:flex;flex-direction:column;color:var(--muted);font-size:13px;font-weight:600}
.tp-day-date b{font-size:38px;font-weight:300;line-height:1.05;color:var(--ink);letter-spacing:-.02em}
.tp-day-date .faint{color:var(--faint);font-weight:500}
.tp-group{margin:22px 0}
.tp-group h4{display:flex;align-items:center;gap:8px}
.tp-group h4 span{margin-left:auto;font-weight:500;color:var(--faint)}

/* budget & settings */
.tp-two{display:grid;grid-template-columns:1fr 1fr;gap:44px;margin-top:32px}
.tp-cat{display:grid;grid-template-columns:150px 1fr 72px;gap:12px;align-items:center;margin:14px 0}
.tp-cat-name{display:inline-flex;align-items:center;gap:8px;font-weight:500;font-size:14px}
.tp-cat-amt{text-align:right;font-weight:600;font-size:14px}
.tp-bytrip{display:block;width:100%;text-align:left;background:none;border:0;padding:10px 0}
.tp-bytrip-top{display:flex;justify-content:space-between;gap:8px;margin-bottom:8px;font-weight:600}
.tp-settings{max-width:640px}
.tp-themes{display:flex;gap:14px;flex-wrap:wrap}
.tp-theme{border:0;background:none;padding:0;text-align:center;display:flex;flex-direction:column;gap:8px;align-items:center}
.tp-theme-preview{display:flex;flex-direction:column;gap:6px;width:150px;height:96px;border-radius:18px;padding:14px;box-shadow:0 0 0 1.5px var(--line)}
.tp-theme-preview.light{background:#F6F3EA}
.tp-theme-preview.dark{background:#242427}
.tp-theme-preview i{width:16px;height:16px;border-radius:50%;background:var(--dawn)}
.tp-theme-preview b{height:8px;border-radius:4px;background:#ECE8DB}
.tp-theme-preview.dark b{background:#3B3B40}
.tp-theme-preview b.short{width:60%}
.tp-theme-label{display:inline-flex;align-items:center;gap:6px;font-weight:600;color:var(--muted)}
.tp-theme.on .tp-theme-preview{box-shadow:0 0 0 2.5px var(--accent)}
.tp-theme.on .tp-theme-label{color:var(--ink)}

/* modal & forms */
.tp-overlay{position:fixed;inset:0;background:rgba(10,10,14,.45);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);display:flex;align-items:flex-start;justify-content:center;padding:28px 12px;overflow:auto;z-index:50}
.tp-modal{background:var(--bg);color:var(--ink);border-radius:26px;width:100%;max-width:600px;padding:24px 26px;box-shadow:0 20px 60px rgba(0,0,0,.25)}
.tp-modal-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}
.tp-modal-head h2{font-size:26px}
.tp-types{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:18px}
.tp-type{border:0;background:var(--surface);border-radius:999px;padding:6px 12px;display:inline-flex;align-items:center;gap:6px;font-size:13.5px;font-weight:600;color:var(--muted)}
.tp-type svg{color:var(--c)}
.tp-type.on{color:var(--ink);box-shadow:inset 0 0 0 1.5px var(--c);background:color-mix(in srgb,var(--c) 14%,var(--surface))}
.tp-form{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.tp-field{display:block;min-width:0}.tp-field.wide{grid-column:1/-1}
.tp-field>span{display:block;font-size:13px;font-weight:600;color:var(--muted);margin-bottom:5px}
.tp input,.tp select,.tp textarea{font:inherit;width:100%;padding:10px 13px;border:1.5px solid transparent;border-radius:12px;background:var(--surface);color:var(--ink)}
.tp input:focus,.tp select:focus,.tp textarea:focus{outline:none;border-color:var(--accent)}
.tp textarea{resize:vertical}
.tp input::placeholder,.tp textarea::placeholder{color:var(--faint)}
.tp-seg{display:flex;background:var(--surface);border-radius:12px;padding:3px}
.tp-seg button{flex:1;border:0;background:none;padding:7px 10px;font-weight:600;color:var(--muted);border-radius:9px}
.tp-seg button.on{background:var(--surface2);color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.12)}
.tp-days{display:flex;gap:6px}
.tp-days button{width:38px;height:38px;border-radius:50%;border:0;background:var(--surface);font-weight:600;color:var(--muted)}
.tp-days button.on{background:var(--dawn);color:#fff}
.tp-ecats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:18px}
.tp-ecat{display:flex;flex-direction:column;align-items:flex-start;gap:2px;border:0;background:var(--surface);border-radius:18px;padding:12px 16px;text-align:left}
.tp-ecat span{display:inline-flex;align-items:center;gap:7px;font-size:13.5px;font-weight:600;color:var(--muted)}
.tp-ecat svg{color:var(--c)}
.tp-ecat b{font-size:24px;font-weight:300;letter-spacing:-.02em}
.tp-ecat.on{box-shadow:inset 0 0 0 2px var(--c)}
.tp-ecat.static{cursor:default}
.tp-dotmk{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--c);flex:none}
.tp-row-icon .tp-dotmk{width:10px;height:10px;margin-top:6px}
.tp-money{display:flex;gap:8px}
.tp-money select{width:96px;flex:none}
.tp-rates{display:flex;flex-direction:column;gap:10px;max-width:520px}
.tp-rate{display:grid;grid-template-columns:90px 1fr 150px;gap:12px;align-items:center}
.tp-rate span{color:var(--muted)}
.tp-rate b{font-weight:600}
.tp-wheel{position:relative;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;cursor:pointer;
  background:conic-gradient(#ef8a8a,#f0c27b,#e8e48a,#8fd19e,#7fb8e6,#b79be8,#ef8a8a);box-shadow:inset 0 0 0 1px rgba(0,0,0,.12)}
.tp-wheel i{width:18px;height:18px;border-radius:50%;background:var(--bg);display:grid;place-items:center;color:var(--ink);pointer-events:none}
.tp .tp-wheel input{position:absolute;inset:0;width:100%;height:100%;opacity:0;padding:0;border:0;cursor:pointer}
.tp-wheel:focus-within{outline:2px solid var(--accent);outline-offset:2px}
.tp-swatches{display:flex;gap:12px;flex-wrap:wrap;align-items:center}
.tp-swatches button{width:34px;height:34px;border-radius:50%;border:0;box-shadow:inset 0 0 0 1px rgba(0,0,0,.12)}
.tp-swatches button.on{box-shadow:inset 0 0 0 1px rgba(0,0,0,.12),0 0 0 3px var(--bg),0 0 0 5px var(--ink)}
.tp-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:22px}
.tp-place{display:flex;gap:8px;align-items:flex-start;margin-bottom:8px}
.tp-place .tp-loc{flex:1;min-width:0}
.tp-place>.tp-btn{margin-top:3px}
.tp-loc{position:relative}
.tp-loc-row{display:flex;gap:8px}
.tp-loc-row .tp-btn{flex:none;width:42px;padding:0}
.tp-loc>.tp-link{margin-top:6px}
.tp-suggest{position:absolute;left:0;right:0;top:46px;background:var(--surface2);border-radius:16px;box-shadow:0 10px 36px rgba(0,0,0,.22);z-index:5;padding:6px;max-height:260px;overflow:auto}
.tp-suggest p{padding:10px 12px;color:var(--muted);font-size:13.5px}
.tp-suggest button[role=option]{display:flex;gap:8px;align-items:flex-start;width:100%;text-align:left;background:none;border:0;padding:9px 10px;border-radius:10px;font-size:13.5px}
.tp-suggest button[role=option] svg{flex:none;margin-top:3px;color:var(--accent)}
.tp-suggest button[role=option]:hover{background:var(--surface)}


/* home */
.tp-home{display:grid;grid-template-columns:minmax(0,430px) minmax(0,1fr);gap:56px;align-items:center;padding-top:6px}
.tp-home h1{font-size:60px;font-weight:300;letter-spacing:-.035em;line-height:1.02;margin-bottom:12px}
.tp-lede{color:var(--muted);font-size:17px;margin-bottom:26px;max-width:380px}
.tp-home .tp-stats{grid-template-columns:repeat(3,1fr);margin-bottom:26px}
.tp-home .tp-stat b{font-size:38px}
.tp-next{background:var(--surface);border-radius:22px;padding:16px 20px;margin-bottom:26px;display:flex;justify-content:space-between;gap:12px;align-items:center}
.tp-next h4{margin-bottom:4px}
.tp-next b{display:block;font-size:19px;font-weight:600}
.tp-next .tp-sub{margin-top:2px;display:block;font-size:13.5px}
.tp-places-list{display:flex;flex-direction:column;gap:2px;max-height:250px;overflow:auto;margin:0 -10px;padding:0 10px}
.tp-prow{display:flex;align-items:center;gap:14px;width:100%;text-align:left;background:none;border:0;padding:9px 12px;border-radius:16px}
.tp-prow:hover,.tp-prow.on{background:var(--surface)}
.tp-prow-main{display:flex;flex-direction:column;min-width:0}
.tp-prow-main b{font-weight:600}
.tp-prow-main span{font-size:13px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tp-mk{display:inline-block;width:14px;height:14px;border-radius:50%;flex:none;background:var(--c);box-shadow:inset 0 0 0 1px rgba(0,0,0,.18);vertical-align:-2px;margin-right:0}
.tp-mk.now{box-shadow:inset 0 0 0 1px rgba(0,0,0,.18),0 0 0 3px color-mix(in srgb,var(--c) 45%,transparent)}
.tp-mk.future{background:var(--surface2);box-shadow:none;border:3.5px solid var(--c)}
.tp-mk.base{background:var(--ink);box-shadow:none;border:3.5px solid var(--c)}
.tp-globe-legend .tp-mk{margin-right:7px}
.tp-selcard .tp-mk{margin-right:8px;width:11px;height:11px}
.tp-globe-wrap{position:relative;width:100%;max-width:640px;margin:0 auto;aspect-ratio:1/1}
.tp-globe-wrap::before{content:"";position:absolute;inset:9%;border-radius:50%;background:var(--dawn);filter:blur(58px);opacity:.34}
.tp-globe-wrap canvas{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);touch-action:pan-y;cursor:grab}
.tp-globe-hint{position:absolute;bottom:1%;left:0;right:0;text-align:center;font-size:12.5px;color:var(--faint);pointer-events:none}
.tp-globe-legend{display:flex;gap:6px 20px;justify-content:center;flex-wrap:wrap;font-size:12.5px;color:var(--muted);margin-top:8px}
.tp-globe-legend span{display:inline-flex;align-items:center}
.tp-selcard{background:var(--surface);border-radius:22px;padding:16px 20px;margin:18px auto 0;max-width:520px}
.tp-selcard h3{margin-bottom:6px;font-weight:600}
.tp-selrow{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:6px 0;font-size:14px;color:var(--muted)}
.tp-selrow span{min-width:0}

/* groups */
.tp-gsec{background:color-mix(in srgb,var(--gc) var(--gband),transparent);border-radius:30px;padding:24px;margin-bottom:34px}
.tp-ghead{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:12px}
.tp-ghead h3{display:flex;align-items:center;gap:10px;font-size:26px;font-weight:400;letter-spacing:-.02em}
.tp-ghead h3 i{width:14px;height:14px;border-radius:50%;background:var(--gc);box-shadow:inset 0 0 0 1px rgba(0,0,0,.18)}
.tp-gmeta{display:flex;flex-wrap:wrap;align-items:center;gap:6px 22px;color:var(--ink);font-size:13.5px;font-weight:600;margin-bottom:18px}
.tp-gmeta .tp-bar{max-width:220px;min-width:120px;background:color-mix(in srgb,var(--ink) 12%,transparent)}
.tp-gsec .tp-trip{background:var(--bg)}
.tp-gsec .tp-empty{margin:0}
.tp-gitems{margin-bottom:22px}
.tp-gitems-head{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px}
.tp-gitems-head h4{margin:0}
.tp-gsec .tp-row{background:var(--bg)}

@media (max-width:900px){
  .tp-cal-wrap,.tp-two{grid-template-columns:1fr;gap:28px}
  .tp-home{grid-template-columns:1fr;gap:28px}
  .tp-home-globe{order:-1}
  .tp-home h1{font-size:46px}
}
@media (max-width:640px){
  .tp-rate{grid-template-columns:1fr 1fr}
  .tp-rate input{grid-column:1/-1}
  .tp-head{grid-template-columns:1fr auto;padding:14px 16px}
  .tp-tabs{grid-column:1/-1;grid-row:2;justify-content:space-between}
  .tp-tabs button{flex:1;justify-content:center;padding:7px 6px;font-size:13px}
  .tp-tabs button svg{display:none}
  .tp-main{padding:8px 14px 64px}
  .tp-chip,.tp-more,.tp-trip-label{display:none}
  .tp-tg-h .tp-trip-label{display:none}
  .tp-dots{display:flex}
  .tp-cell{min-height:64px}
  .tp-cal-head h2{font-size:28px}
  .tp-form{grid-template-columns:1fr}
  .tp-modal{padding:20px 18px}
  .tp-day{grid-template-columns:1fr;gap:6px}
  .tp-day-date{flex-direction:row;align-items:baseline;gap:8px}
  .tp-day-date b{font-size:26px}
  .tp-cat{grid-template-columns:110px 1fr 60px}
}
@media (prefers-reduced-motion:reduce){.tp *{transition:none!important;animation:none!important}}
`;
