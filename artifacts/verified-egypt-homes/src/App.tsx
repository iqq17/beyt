import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Route, Switch, useLocation, useRoute } from 'wouter';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bath,
  BedDouble,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Grid2x2,
  Heart,
  Images,
  Info,
  KeyRound,
  LayoutGrid,
  Map as MapIcon,
  MapPin,
  MessageCircle,
  Ruler,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Snowflake,
  Sofa,
  Wifi,
  X,
} from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';
import AdminPanel, { type ManagedListingRecord } from './features/admin/AdminPanel';
import AboutPage from './features/about/AboutPage';
import ContactWizard from './features/about/ContactWizard';
import { mediaUrl } from './lib/media-url';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './components/ui/dialog';

type Listing = {
  id: string; title: string; area: string; monthlyRent: number; monthlyFees: number; utilitiesEstimate: number;
  brokerFee: string; bedrooms: number; bathrooms: number; sqm: number; floor?: number; furnished: boolean; shortTerm: boolean;
  internetIncluded: boolean; airConditioning?: boolean; elevator?: boolean; videoId?: string; videoCover?: string; videoUrl?: string;
  sampleOnly: boolean; localDemo?: boolean; images: string[]; summary: string; rules: string[];
  verifiedAt?: string; neighborhood: string; availableFrom?: string;
};
type Neighborhood = { name: string; expatFriendliness: string; noise: string; internetReliability: string; powerCuts: string; waterPressure: string; highlights: string };
type TelegramMiniAppApi = {
  initData: string;
  ready: () => void;
  expand: () => void;
  isVersionAtLeast?: (version: string) => boolean;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  openTelegramLink?: (url: string) => void;
  BackButton?: {
    show: () => void;
    hide: () => void;
    onClick: (callback: () => void) => void;
    offClick: (callback: () => void) => void;
  };
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramMiniAppApi };
  }
}

const listings: Listing[] = [];

const neighborhoods: Neighborhood[] = [
  { name:'Zamalek', expatFriendliness:'Very established international community', noise:'Lively main roads; quieter residential side streets', internetReliability:'Generally good; confirm provider and speed at address', powerCuts:'Building backup varies by property', waterPressure:'Ask about upper-floor pressure during tour', highlights:'Walkable cafés, galleries, river paths and groceries; central island location.' },
  { name:'Maadi', expatFriendliness:'Long-standing international and family community', noise:'Leafy residential pockets with calmer evenings', internetReliability:'Multiple providers in many streets; check exact building', powerCuts:'Generator provision differs by building', waterPressure:'Typically property-specific; test taps during viewing', highlights:'Green streets, international schools, family services and relaxed local cafés.' },
  { name:'New Cairo', expatFriendliness:'Growing international community, especially near compounds', noise:'More spacious and generally quieter; traffic on key routes', internetReliability:'Newer infrastructure in many compounds; verify contract options', powerCuts:'Compound-level backup may be available; confirm scope', waterPressure:'Compound systems vary; ask the management office', highlights:'Newer compounds, malls and offices; car journeys are part of daily life.' },
  { name:'Dokki', expatFriendliness:'Central, mixed local and international residents', noise:'Urban and active; quieter streets exist away from main avenues', internetReliability:'Provider availability varies street by street', powerCuts:'Confirm generator and lift backup with building', waterPressure:'Building and floor dependent', highlights:'Central transport links, universities, clinics and everyday neighbourhood shops.' },
];

const money = (amount: number) => `EGP ${amount.toLocaleString('en-US')}`;
const compactMoney = (amount: number) => `EGP ${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(amount)}`;
const total = (home: Listing) => home.monthlyRent + home.monthlyFees + home.utilitiesEstimate;
const formatAvailabilityDate = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};
const availabilityLabel = (home: Listing) => {
  if (!home.availableFrom) return 'Availability to confirm';
  const prefix = home.sampleOnly ? 'Example availability' : home.localDemo ? 'Entered availability' : 'Available from';
  return `${prefix} · ${formatAvailabilityDate(home.availableFrom)}`;
};
const brokerTelegramUsername = 'ibr_qm';

function brokerChatUrl(message: string) {
  const query = new URLSearchParams({ text: message });
  return `https://t.me/${brokerTelegramUsername}?${query.toString()}`;
}

function openBrokerChat(message: string) {
  const url = brokerChatUrl(message);
  const telegram = window.Telegram?.WebApp;
  if (telegram?.initData && typeof telegram.openTelegramLink === 'function') {
    telegram.openTelegramLink(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

const whatsappUrl = 'https://wa.me/201101563637';
const bedLabel = (home: Listing) => home.bedrooms === 0 ? 'Studio' : `${home.bedrooms} bed`;
const bathLabel = (home: Listing) => home.bathrooms ? `${home.bathrooms} bath` : 'Baths —';
const coverImage = (home: Listing) => home.images[0] || home.videoCover || '';
const shortDate = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
const listingTag = (home: Listing) => home.sampleOnly ? 'Sample' : home.localDemo ? 'Local demo' : '';

/* ------------------------------------------------------------------ */
/* Shell: header, navigation, footer                                    */
/* ------------------------------------------------------------------ */

const navItems = (location: string) => [
  { href: '/', label: 'Explore', Icon: Compass, active: location === '/' || location.startsWith('/listing/') },
  { href: '/saved', label: 'Saved', Icon: Heart, active: location === '/saved' },
  { href: '/about', label: 'Contact', Icon: MessageCircle, active: location === '/about' || location === '/neighbourhoods' },
];

function Header({ location, savedCount, isTelegramMiniApp, onEnquire }: { location: string; savedCount: number; isTelegramMiniApp: boolean; onEnquire: () => void }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return (
    <header className={`b-header${scrolled ? ' is-scrolled' : ''}`}>
      <div className="b-header-inner">
        <Link href="/" className="b-brand" aria-label="Beyt home">Beyt<span className="b-brand-dot" aria-hidden="true" /></Link>
        <nav className="b-nav" aria-label="Primary navigation" data-testid="nav-mobile-renter">
          {navItems(location).map(({ href, label, active }) => (
            <Link key={href} href={href} className={`b-nav-link${active ? ' is-active' : ''}`} aria-current={active ? 'page' : undefined}>
              {label}
              {href === '/saved' && savedCount > 0 && <span className="b-nav-count">{savedCount}</span>}
            </Link>
          ))}
        </nav>
        <div className="b-header-actions">
          <button type="button" className="b-enquire-button" onClick={onEnquire} aria-label="Start a Telegram enquiry with Muhammad" data-testid="button-telegram-float">
            <Send size={14} aria-hidden="true" /><span>Enquire</span>
          </button>
        </div>
      </div>
    </header>
  );
}

function TabBar({ location, savedCount }: { location: string; savedCount: number }) {
  return (
    <nav className="b-tabbar" aria-label="Mobile navigation">
      {navItems(location).map(({ href, label, Icon, active }) => (
        <Link key={href} href={href} className={`b-tab${active ? ' is-active' : ''}`} aria-current={active ? 'page' : undefined} data-testid={`link-mobile-${label.toLowerCase()}`}>
          <span className="b-tab-icon"><Icon size={20} strokeWidth={active ? 2.1 : 1.7} fill={active && href === '/saved' ? 'currentColor' : 'none'} />{href === '/saved' && savedCount > 0 && <span className="b-tab-badge">{savedCount}</span>}</span>
          <span>{label}</span>
        </Link>
      ))}
    </nav>
  );
}

function Footer() {
  return (
    <footer className="b-footer">
      <div className="b-footer-top">
        <div className="b-footer-brand">
          <span className="b-brand">Beyt<span className="b-brand-dot" aria-hidden="true" /></span>
          <p>Verified homes across Egypt, with clear monthly costs and a direct line to the broker.</p>
        </div>
        <div className="b-footer-cols">
          <div><span className="b-footer-heading">Browse</span><Link href="/">Rentals in Cairo</Link><Link href="/saved">Saved homes</Link></div>
          <div><span className="b-footer-heading">Talk to Beyt</span><a href={brokerChatUrl('Hi Muhammad, I have a question about a home on Beyt.')} target="_blank" rel="noopener noreferrer">Telegram</a><a href={whatsappUrl} target="_blank" rel="noopener noreferrer" data-testid="button-whatsapp-float">WhatsApp</a><Link href="/about">Contact form</Link></div>
        </div>
      </div>
      <div className="b-footer-bottom"><span>{/* Discreet way into the property workspace: the © mark links to /admin. */}<Link href="/admin" className="b-admin-entry" aria-label="Broker sign-in" data-testid="link-admin">©</Link> Beyt</span><span>Listings are reviewed before publishing. Confirm current availability with Beyt.</span></div>
    </footer>
  );
}

/* ------------------------------------------------------------------ */
/* Listing card                                                         */
/* ------------------------------------------------------------------ */

function SaveButton({ saved, onClick, label, className = '' }: { saved: boolean; onClick: () => void; label: string; className?: string }) {
  return (
    <button type="button" aria-label={saved ? `Remove ${label} from saved properties` : `Save ${label}`} aria-pressed={saved} className={`b-heart${saved ? ' is-saved' : ''} ${className}`} onClick={(event) => { event.preventDefault(); event.stopPropagation(); onClick(); }}>
      <Heart size={17} fill={saved ? 'currentColor' : 'none'} strokeWidth={1.9} />
    </button>
  );
}

function ListingCard({ home, saved, onSave }: { home: Listing; saved: boolean; onSave: (id: string) => void }) {
  const tag = listingTag(home);
  return (
    <article className="b-card">
      <Link href={`/listing/${home.id}`} className="b-card-media" aria-label={`View ${home.title}`}>
        {coverImage(home) ? <img src={coverImage(home)} alt={`Property preview for ${home.title}`} loading="lazy" /> : <span className="b-card-noimage"><Building2 size={28} /></span>}
        {tag && <span className="b-card-tag">{tag}</span>}
        {home.availableFrom && <span className="b-card-avail"><CalendarDays size={12} />From {shortDate(home.availableFrom)}</span>}
        {home.images.length > 1 && <span className="b-card-count"><Images size={12} />{home.images.length}</span>}
      </Link>
      <SaveButton saved={saved} onClick={() => onSave(home.id)} label={home.title} className="b-card-heart" />
      <Link href={`/listing/${home.id}`} className="b-card-body">
        <span className="b-card-loc">{home.area}{home.sqm ? <> · {home.sqm} m²</> : null}</span>
        <span className="b-card-title">{home.title}</span>
        <span className="b-card-specs">
          <span><BedDouble size={14} />{bedLabel(home)}</span>
          <span><Bath size={14} />{bathLabel(home)}</span>
          <span><Sofa size={14} />{home.furnished ? 'Furnished' : home.localDemo ? 'To confirm' : 'Unfurnished'}</span>
        </span>
        <span className="b-card-price"><strong>{money(total(home))}</strong><small>/ month est.</small></span>
      </Link>
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* Home                                                                 */
/* ------------------------------------------------------------------ */

function SelectPill({ label, value, onChange, children, ariaLabel }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode; ariaLabel: string }) {
  return (
    <label className={`b-select${value ? ' has-value' : ''}`}>
      <span className="b-select-label">{label}</span>
      <select aria-label={ariaLabel} value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>
      <ChevronDown size={14} aria-hidden="true" />
    </label>
  );
}

function HomePage({ saved, onSave, homeListings, listingError }: { saved: string[]; onSave: (id: string) => void; homeListings: Listing[]; listingError: string }) {
  const [intent, setIntent] = useState<'buy' | 'rent'>('rent');
  const [area, setArea] = useState(() => new URLSearchParams(window.location.search).get('area') || '');
  const [maxBudget, setMaxBudget] = useState('');
  const [bedrooms, setBedrooms] = useState('');
  const [bathrooms, setBathrooms] = useState('');
  const [availableBy, setAvailableBy] = useState('');
  const [search, setSearch] = useState('');
  const [furnished, setFurnished] = useState(false);
  const [short, setShort] = useState(false);
  const [internet, setInternet] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [view, setView] = useState<'grid' | 'map'>('grid');
  const [showAllListings, setShowAllListings] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [mobileView, setMobileView] = useState<'map' | 'results'>('map');
  const initialCount = 6;
  const filtered = useMemo(() => intent === 'rent' ? homeListings.filter((home) =>
    (!area || home.area === area) &&
    (!maxBudget || total(home) <= Number(maxBudget)) &&
    (!bedrooms || home.bedrooms >= Number(bedrooms)) &&
    (!bathrooms || home.bathrooms >= Number(bathrooms)) &&
    (!availableBy || Boolean(home.availableFrom && home.availableFrom <= availableBy)) &&
    (!furnished || home.furnished) &&
    (!short || home.shortTerm) &&
    (!internet || home.internetIncluded) &&
    (!search || `${home.title} ${home.area} ${home.summary} Cairo Egypt`.toLowerCase().includes(search.toLowerCase()))
  ) : [], [intent, area, maxBudget, bedrooms, bathrooms, availableBy, furnished, short, internet, search, homeListings]);
  const visibleListings = showAllListings ? filtered : filtered.slice(0, initialCount);
  useEffect(() => {
    setShowAllListings(false);
  }, [intent, area, maxBudget, bedrooms, bathrooms, availableBy, furnished, short, internet, search]);
  useEffect(() => {
    if (!filtered.some((home) => home.id === selectedId)) setSelectedId(filtered[0]?.id || '');
  }, [filtered, selectedId]);
  const selectedHome = filtered.find((home) => home.id === selectedId) || filtered[0];
  const selectArea = (name: string) => {
    setArea(name);
    const first = filtered.find((home) => home.area === name);
    if (first) setSelectedId(first.id);
    setMobileView('map');
  };
  const areaPositions: Record<string, { x: number; y: number }> = {
    Zamalek: { x: 53, y: 39 }, Dokki: { x: 43, y: 56 }, Maadi: { x: 61, y: 76 }, 'New Cairo': { x: 82, y: 47 },
  };
  const areaGroups = neighborhoods.flatMap((hood) => {
    const properties = filtered.filter((home) => home.area === hood.name);
    if (properties.length === 0) return [];
    const lowest = properties.reduce((current, candidate) => total(candidate) < total(current) ? candidate : current);
    return [{ hood, properties, lowest }];
  });
  const areaCount = (name: string) => homeListings.filter((home) => home.area === name).length;
  const moreFilterCount = Number(Boolean(bathrooms)) + Number(furnished) + Number(short) + Number(internet);
  const activeFilterCount = Number(Boolean(area)) + Number(Boolean(bedrooms)) + Number(Boolean(maxBudget)) + Number(Boolean(availableBy)) + moreFilterCount;
  const clearFilters = () => {
    setArea(''); setMaxBudget(''); setBedrooms(''); setBathrooms(''); setAvailableBy(''); setSearch('');
    setFurnished(false); setShort(false); setInternet(false); setShowAllListings(false);
  };
  const openBuyerInquiry = () => {
    const preferredLocation = search.trim();
    const locationText = preferredLocation ? ` in ${preferredLocation}` : ' anywhere in Egypt';
    openBrokerChat(`Hi Muhammad, I'm looking to buy a residential home${locationText}. Could you help me explore current options?`);
  };
  const openRentalInquiry = () => {
    const preferredLocation = search.trim() || area;
    const locationText = preferredLocation ? ` around ${preferredLocation}` : ' in another area of Egypt';
    const dateText = availableBy ? ` I’m looking to move in by ${formatAvailabilityDate(availableBy)}.` : '';
    openBrokerChat(`Hi Muhammad, I'm looking to rent a residential home${locationText}.${dateText} Could you help me find current options?`);
  };
  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (intent === 'buy') {
      openBuyerInquiry();
      return;
    }
    document.getElementById('homes')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <main className="b-page b-home">
      <section className="b-hero">
        <span className="b-eyebrow"><ShieldCheck size={13} />Reviewed listings · Cairo</span>
        <h1 className="b-display">{intent === 'rent' ? <>Apartments for rent in Cairo, <em>clearly priced.</em></> : <>Buying a home in Egypt, <em>made personal.</em></>}</h1>
        <p className="b-lede">{intent === 'rent' ? 'Compare monthly rent, building fees and estimated utilities in one honest number, then message the broker directly.' : 'Sale listings aren’t displayed yet. Tell Beyt where you’d like to buy and Muhammad will share current options.'}</p>
      </section>

      <section className="b-search" aria-label="Search homes across Egypt">
        <div className="b-segment" role="tablist" aria-label="Choose whether to buy or rent">
          <button type="button" role="tab" aria-selected={intent === 'rent'} className={intent === 'rent' ? 'is-active' : ''} onClick={() => setIntent('rent')}>Rent</button>
          <button type="button" role="tab" aria-selected={intent === 'buy'} className={intent === 'buy' ? 'is-active' : ''} onClick={() => { setIntent('buy'); setFiltersOpen(false); }}>Buy</button>
        </div>
        <form className="b-search-row" role="search" onSubmit={handleSearch}>
          <label className="b-search-input">
            <Search size={18} aria-hidden="true" />
            <input aria-label="City, area or compound" placeholder={intent === 'rent' ? 'Area, compound or feature' : 'Where would you like to buy?'} value={search} onChange={(event) => setSearch(event.target.value)} />
            {search && <button type="button" className="b-input-clear" aria-label="Clear search" onClick={() => setSearch('')}><X size={14} /></button>}
          </label>
          {intent === 'rent' && <button type="button" className={`b-filter-toggle${filtersOpen || (activeFilterCount - Number(Boolean(area))) > 0 ? ' is-active' : ''}`} aria-label="Filters" aria-expanded={filtersOpen} aria-controls="home-search-filters" data-testid="button-toggle-mobile-filters" onClick={() => setFiltersOpen((open) => !open)}>
            <SlidersHorizontal size={18} />{activeFilterCount - Number(Boolean(area)) > 0 && <span className="b-count-dot">{activeFilterCount - Number(Boolean(area))}</span>}
          </button>}
          <button className={`b-search-submit${intent === 'rent' ? ' is-rent' : ''}`} type="submit">{intent === 'rent' ? 'Search' : 'Ask about buying'}<ArrowRight size={16} /></button>
        </form>
        {intent === 'rent' && <>
          <div className={`b-filter-row${filtersOpen ? ' is-open' : ''}`} id="home-search-filters">
            <SelectPill label="Bedrooms" ariaLabel="Minimum bedrooms" value={bedrooms} onChange={setBedrooms}>
              <option value="">Any</option><option value="1">1+</option><option value="2">2+</option><option value="3">3+</option>
            </SelectPill>
            <SelectPill label="Monthly total" ariaLabel="Maximum monthly total" value={maxBudget} onChange={setMaxBudget}>
              <option value="">Any budget</option><option value="30000">Up to EGP 30k</option><option value="40000">Up to EGP 40k</option><option value="50000">Up to EGP 50k</option>
            </SelectPill>
            <label className={`b-select b-select-date${availableBy ? ' has-value' : ''}`}>
              <span className="b-select-label">Move in by</span>
              <span className="b-select-value">{availableBy ? formatAvailabilityDate(availableBy) : 'Any date'}</span>
              <input id="rental-available-by" type="date" aria-label="Move-in date; show homes available on or before this date" value={availableBy} onClick={(event) => { try { event.currentTarget.showPicker?.(); } catch { /* picker not supported */ } }} onChange={(event) => setAvailableBy(event.target.value)} />
              {availableBy ? <button type="button" aria-label="Clear move-in date" onClick={(event) => { event.preventDefault(); setAvailableBy(''); }}><X size={13} /></button> : <CalendarDays size={14} aria-hidden="true" />}
            </label>
            <button type="button" className={`b-more-filters${filtersOpen || moreFilterCount ? ' is-active' : ''}`} aria-expanded={filtersOpen} aria-controls="home-more-filters" data-testid="button-toggle-home-filters" onClick={() => setFiltersOpen((open) => !open)}>
              <SlidersHorizontal size={15} />More{moreFilterCount > 0 && <span className="b-count-dot">{moreFilterCount}</span>}
            </button>
          </div>
          {filtersOpen && <div className="b-more-panel" id="home-more-filters">
            <div className="b-more-group">
              <span className="b-select-label">Bathrooms</span>
              <div className="b-chip-set" role="group" aria-label="Minimum bathrooms">
                {['', '1', '2', '3'].map((value) => <button type="button" key={value || 'any'} className={`b-chip${bathrooms === value ? ' is-active' : ''}`} aria-pressed={bathrooms === value} onClick={() => setBathrooms(value)}>{value ? `${value}+` : 'Any'}</button>)}
              </div>
            </div>
            <div className="b-more-group">
              <span className="b-select-label">Features</span>
              <div className="b-chip-set">
                <button type="button" className={`b-chip${furnished ? ' is-active' : ''}`} aria-pressed={furnished} onClick={() => setFurnished((value) => !value)}><Sofa size={14} />Furnished</button>
                <button type="button" className={`b-chip${short ? ' is-active' : ''}`} aria-pressed={short} onClick={() => setShort((value) => !value)}><CalendarDays size={14} />Flexible lease</button>
                <button type="button" className={`b-chip${internet ? ' is-active' : ''}`} aria-pressed={internet} onClick={() => setInternet((value) => !value)}><Wifi size={14} />Internet included</button>
              </div>
            </div>
          </div>}
        </>}
      </section>

      {intent === 'rent' && homeListings.length > 0 && <section className="b-areas" aria-label="Explore Cairo neighborhoods">
        <div className="b-area-scroll">
          <button type="button" className={`b-area${!area ? ' is-active' : ''}`} aria-pressed={!area} onClick={() => setArea('')}>All areas<small>{homeListings.length}</small></button>
          {neighborhoods.map((hood) => <button type="button" key={hood.name} className={`b-area${area === hood.name ? ' is-active' : ''}`} onClick={() => selectArea(area === hood.name ? '' : hood.name)} aria-pressed={area === hood.name} data-testid={`button-area-${hood.name.toLowerCase().replace(/\s+/g, '-')}`}>
            {hood.name}<small>{areaCount(hood.name)}</small>
          </button>)}
        </div>
      </section>}

      <section id="homes" className="b-results">
        {intent === 'buy' ? <div className="b-empty b-empty-feature">
          <span className="b-empty-icon"><KeyRound size={22} /></span>
          <h2 className="b-title">Looking to buy a home in Egypt?</h2>
          <p>Sale listings aren’t displayed yet. Share a city or area and Beyt will help you explore buying opportunities.</p>
          <button type="button" className="b-btn b-btn-primary" onClick={openBuyerInquiry}>Ask Beyt about buying<ArrowRight size={16} /></button>
        </div> : filtered.length ? <>
          <div className="b-results-head">
            <div>
              <h2 className="b-title">{filtered.length} {filtered.length === 1 ? 'home' : 'homes'}{area ? ` in ${area}` : ' in Cairo'}</h2>
              <p className="b-results-note"><Info size={13} />Totals include rent, building fees and estimated utilities.</p>
            </div>
            <div className="b-results-tools">
              {activeFilterCount > 0 && <button type="button" className="b-text-button" onClick={clearFilters} data-testid="button-clear-search">Clear filters</button>}
              <div className="b-view-toggle" role="tablist" aria-label="Browse view">
                <button type="button" role="tab" aria-selected={view === 'grid'} className={view === 'grid' ? 'is-active' : ''} onClick={() => setView('grid')}><LayoutGrid size={15} />List</button>
                <button type="button" role="tab" aria-selected={view === 'map'} className={view === 'map' ? 'is-active' : ''} onClick={() => setView('map')} data-testid="tab-map-view"><MapIcon size={15} />Map</button>
              </div>
            </div>
          </div>

          {view === 'grid' ? <>
            <div className="b-grid">{visibleListings.map((home) => <ListingCard key={home.id} home={home} saved={saved.includes(home.id)} onSave={onSave} />)}</div>
            {filtered.length > initialCount && <button type="button" className="b-show-more" aria-expanded={showAllListings} data-testid="button-toggle-home-listings" onClick={() => setShowAllListings((showing) => !showing)}>{showAllListings ? 'Show fewer homes' : `Show all ${filtered.length} homes`}<ChevronDown size={15} aria-hidden="true" className={showAllListings ? 'is-flipped' : ''} /></button>}
          </> : <div id="map-discovery" className="b-map-layout">
            <div className="b-map-switch" role="tablist" aria-label="Map or list">
              <button type="button" role="tab" aria-selected={mobileView === 'map'} className={mobileView === 'map' ? 'is-active' : ''} onClick={() => setMobileView('map')}><MapPin size={14} />Map</button>
              <button type="button" role="tab" aria-selected={mobileView === 'results'} className={mobileView === 'results' ? 'is-active' : ''} onClick={() => setMobileView('results')} data-testid="tab-results-view">Matches <span>{filtered.length}</span></button>
            </div>
            <section className={`b-map${mobileView === 'results' ? ' is-mobile-hidden' : ''}`} aria-label="Illustrative Cairo rental map">
              <div className="b-map-canvas">
                <div className="b-map-river" aria-hidden="true" />
                <div className="b-map-road b-map-road-a" aria-hidden="true" /><div className="b-map-road b-map-road-b" aria-hidden="true" /><div className="b-map-road b-map-road-c" aria-hidden="true" />
                <span className="b-map-label" style={{ left: '30%', top: '20%' }}>CAIRO</span><span className="b-map-label" style={{ left: '76%', top: '28%' }}>EAST CAIRO</span><span className="b-map-label" style={{ left: '38%', top: '88%' }}>SOUTH</span>
                {neighborhoods.map((hood) => {
                  const count = filtered.filter((home) => home.area === hood.name).length;
                  const point = areaPositions[hood.name];
                  return <button type="button" key={hood.name} className={`b-map-area${area === hood.name ? ' is-active' : ''}${count ? '' : ' is-muted'}`} style={{ left: `${point.x}%`, top: `${point.y}%` }} onClick={() => selectArea(hood.name)} aria-label={`Show ${count} matching properties in ${hood.name}`} data-testid={`map-area-${hood.name.toLowerCase().replace(/\s+/g, '-')}`}>{hood.name}</button>;
                })}
                {areaGroups.map(({ hood, properties, lowest }) => {
                  const point = areaPositions[hood.name];
                  const isSelectedArea = selectedHome?.area === hood.name;
                  return <button type="button" key={`price-${hood.name}`} className={`b-map-pin${isSelectedArea ? ' is-selected' : ''}`} style={{ left: `${Math.min(point.x + 5, 87)}%`, top: `${Math.min(point.y + 8, 86)}%` }} onClick={() => setSelectedId(lowest.id)} aria-label={`Select rentals in ${hood.name}: ${properties.length} matching, from ${compactMoney(total(lowest))} per month estimate`}>
                    {compactMoney(total(lowest))}<small>/mo</small>{properties.length > 1 && <i>{properties.length}</i>}
                  </button>;
                })}
                <div className="b-map-note"><strong>Illustrative, not to scale</strong><span>Approximate neighbourhood markers only; no exact addresses.</span></div>
              </div>
              {selectedHome && <Link href={`/listing/${selectedHome.id}`} className="b-map-preview" aria-label={`Selected rental: ${selectedHome.title}`} data-testid="card-selected-property">
                <img src={coverImage(selectedHome)} alt="" />
                <span className="b-map-preview-body">
                  <span className="b-card-loc">{selectedHome.area} · Cairo</span>
                  <strong className="b-map-preview-title" data-testid={`link-selected-listing-${selectedHome.id}`}>{selectedHome.title}</strong>
                  <span className="b-card-specs"><span><BedDouble size={13} />{bedLabel(selectedHome)}</span><span><Bath size={13} />{bathLabel(selectedHome)}</span>{selectedHome.sqm ? <span><Ruler size={13} />{selectedHome.sqm} m²</span> : null}</span>
                  <span className="b-card-price"><strong>{money(total(selectedHome))}</strong><small>/ month est.</small></span>
                </span>
                <ArrowUpRight size={18} className="b-map-preview-arrow" />
              </Link>}
            </section>
            <section className={`b-match-list${mobileView === 'map' ? ' is-mobile-hidden' : ''}`} aria-label="Matching Cairo rental properties">
              {filtered.map((home) => <button type="button" key={home.id} className={`b-match${selectedHome?.id === home.id ? ' is-selected' : ''}`} onClick={() => { setSelectedId(home.id); setMobileView('map'); }} aria-pressed={selectedHome?.id === home.id} data-testid={`result-property-${home.id}`}>
                <img src={coverImage(home)} alt="" />
                <span className="b-match-copy">
                  <span className="b-card-loc">{home.area}{home.sqm ? ` · ${home.sqm} m²` : ''}</span>
                  <strong>{home.title}</strong>
                  <span className="b-match-meta">{bedLabel(home)} · {bathLabel(home)}</span>
                  <span className="b-match-price">{money(total(home))}<small> / mo</small></span>
                </span>
                <SaveButton saved={saved.includes(home.id)} onClick={() => onSave(home.id)} label={home.title} className="b-match-heart" />
              </button>)}
            </section>
          </div>}
        </> : <div className="b-empty" data-testid="status-no-results">
          <span className="b-empty-icon"><Compass size={22} /></span>
          <h2 className="b-title">{listingError ? 'Listings could not load' : homeListings.length ? 'No rentals match these filters' : 'Current rentals are being added'}</h2>
          <p>{listingError || (homeListings.length ? availableBy ? `No listings with an availability date on or before ${formatAvailabilityDate(availableBy)} match. Try changing your filters or ask Beyt to confirm current options.` : 'Try changing your filters or ask Beyt about current rentals in this area.' : 'We’re adding current listings. Contact Beyt for available rentals while the listings are being prepared.')}</p>
          <div className="b-empty-actions">
            <button type="button" className="b-btn b-btn-ghost" onClick={listingError ? () => window.location.reload() : clearFilters} data-testid={listingError ? 'button-retry-listings' : 'button-clear-search'}>{listingError ? 'Try again' : 'Clear search'}</button>
            <button type="button" className="b-btn b-btn-primary" onClick={openRentalInquiry}>Ask about this area<ArrowRight size={16} /></button>
          </div>
        </div>}
      </section>

      {intent === 'rent' && <section className="b-promise" aria-label="How Beyt works">
        <div><span className="b-promise-num">01</span><h3>Reviewed before publishing</h3><p>Every listing is checked by Beyt before it goes live.</p></div>
        <div><span className="b-promise-num">02</span><h3>One honest monthly number</h3><p>Rent, building fees and an estimate for utilities, together.</p></div>
        <div><span className="b-promise-num">03</span><h3>Talk to a real broker</h3><p>Message Muhammad on Telegram or WhatsApp. You review every message first.</p></div>
      </section>}
      <Footer />
    </main>
  );
}

/* ------------------------------------------------------------------ */
/* Listing detail                                                       */
/* ------------------------------------------------------------------ */

function ListingPhotoGallery({ home, photos, onOpenViewer }: { home: Listing; photos: string[]; onOpenViewer: (index: number) => void }) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  if (!photos.length) return <div className="b-gallery-empty"><Building2 size={28} />Photos are not available for this listing.</div>;
  const onScroll = () => {
    const strip = stripRef.current;
    if (strip) setCurrent(Math.round(strip.scrollLeft / strip.clientWidth));
  };
  return <section className={`b-gallery b-gallery-${Math.min(photos.length, 5)}`} aria-label="Rental property photos">
    <div className="b-gallery-mosaic">
      {photos.slice(0, 5).map((src, index) => <button key={`${home.id}-m-${index}`} type="button" className="b-gallery-tile" onClick={() => onOpenViewer(index)} aria-label={`Open photo ${index + 1} of ${photos.length}`}>
        <img src={src} alt={index === 0 ? `Property view 1 of ${home.title}` : ''} />
      </button>)}
    </div>
    <div className="b-gallery-strip" ref={stripRef} onScroll={onScroll}>
      {photos.map((src, index) => <button key={`${home.id}-s-${index}`} type="button" onClick={() => onOpenViewer(index)} aria-label={`Open photo ${index + 1} of ${photos.length}`}><img src={src} alt="" /></button>)}
    </div>
    <span className="b-gallery-counter">{current + 1} / {photos.length}</span>
    <button type="button" className="b-gallery-all" onClick={() => onOpenViewer(0)}><Grid2x2 size={15} />Show all {photos.length} photos</button>
  </section>;
}

function Fact({ icon, label, value }: { icon: ReactNode; label: string; value: ReactNode }) {
  return <div className="b-fact">{icon}<span><small>{label}</small><strong>{value}</strong></span></div>;
}

function ListingPage({ saved, onSave, onTour, homeListings, loaded }: { saved: string[]; onSave: (id: string) => void; onTour: (id: string) => void; homeListings: Listing[]; loaded: boolean }) {
  const [, params] = useRoute('/listing/:id');
  const home = homeListings.find((item) => item.id === params?.id);
  const photos = home ? (home.images.length ? home.images : home.videoCover ? [home.videoCover] : []) : [];
  const [activePhoto, setActivePhoto] = useState(0);
  const [photoViewerOpen, setPhotoViewerOpen] = useState(false);
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  useEffect(() => { setActivePhoto(0); window.scrollTo(0, 0); }, [home?.id]);
  useEffect(() => {
    if (!photoViewerOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPhotoViewerOpen(false);
      if (event.key === 'ArrowLeft' && photos.length) setActivePhoto((current) => (current - 1 + photos.length) % photos.length);
      if (event.key === 'ArrowRight' && photos.length) setActivePhoto((current) => (current + 1) % photos.length);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [photoViewerOpen, photos.length]);
  if (!home) return <main className="b-page"><div className="b-empty b-empty-page">{loaded ? <><span className="b-empty-icon"><Compass size={22} /></span><h1 className="b-title">Property not found</h1><p>This listing may have been rented or paused.</p><Link href="/" className="b-btn b-btn-primary">Back to rentals<ArrowRight size={16} /></Link></> : <p>Loading property…</p>}</div></main>;
  const hood = neighborhoods.find((item) => item.name === home.neighborhood) ?? {
    name: home.area, expatFriendliness: 'Local context to confirm', noise: 'Ask the broker about the immediate area',
    internetReliability: 'Confirm provider options at this address', powerCuts: 'Confirm building backup arrangements',
    waterPressure: 'Check during a property visit', highlights: 'Ask the broker for local area information.',
  };
  const isTestListing = Boolean(home.sampleOnly || home.localDemo);
  const isSaved = saved.includes(home.id);
  const city = home.localDemo ? 'Egypt' : 'Cairo';
  const similarHomes = homeListings
    .filter((item) => item.id !== home.id)
    .sort((a, b) => Number(b.neighborhood === home.neighborhood) - Number(a.neighborhood === home.neighborhood) || Math.abs(a.bedrooms - home.bedrooms) - Math.abs(b.bedrooms - home.bedrooms))
    .slice(0, 3);
  const availabilityCaption = home.sampleOnly ? 'Example availability' : home.localDemo ? home.availableFrom ? 'Entered availability' : 'Availability to confirm' : home.availableFrom ? 'Available from' : 'Availability';
  const availabilityDate = home.availableFrom ? formatAvailabilityDate(home.availableFrom) : 'To confirm';
  const hasExtras = Boolean(home.monthlyFees || home.utilitiesEstimate);
  const showPhoto = (index: number) => {
    if (photos.length) setActivePhoto((index + photos.length) % photos.length);
  };
  const statusLabel = home.sampleOnly ? 'Sample rental · not a live offer' : home.localDemo ? 'Local demo listing · not shared' : 'Reviewed rental listing';
  const amenities = [
    { show: home.furnished || !home.localDemo, icon: <Sofa size={16} />, label: home.furnished ? 'Furnished' : 'Unfurnished' },
    { show: home.internetIncluded, icon: <Wifi size={16} />, label: 'Internet included' },
    { show: Boolean(home.airConditioning), icon: <Snowflake size={16} />, label: 'Air conditioning' },
    { show: Boolean(home.elevator), icon: <Building2 size={16} />, label: 'Elevator' },
    { show: true, icon: <CalendarDays size={16} />, label: home.localDemo ? 'Lease terms to confirm' : home.shortTerm ? 'Flexible terms to ask about' : 'Longer lease' },
  ].filter((item) => item.show);

  return (
    <main className="b-page b-detail">
      <div className="b-detail-top">
        <Link href="/" className="b-back"><ArrowLeft size={16} />All rentals</Link>
        <SaveButton saved={isSaved} onClick={() => onSave(home.id)} label={home.title} className="b-detail-heart" />
      </div>
      <ListingPhotoGallery home={home} photos={photos} onOpenViewer={(index) => { showPhoto(index); setPhotoViewerOpen(true); }} />

      <div className="b-detail-grid">
        <div className="b-detail-main">
          <header className="b-detail-head">
            <span className={`b-status${isTestListing ? ' is-test' : ''}`}>{isTestListing ? <Info size={13} /> : <ShieldCheck size={13} />}{statusLabel}</span>
            <h1 className="b-detail-title">{home.title}</h1>
            <p className="b-detail-loc"><MapPin size={15} />{home.area}, {city}<span>·</span>Area context only</p>
          </header>

          <div className="b-facts" aria-label="Property attributes">
            <Fact icon={<BedDouble size={20} />} label="Bedrooms" value={home.bedrooms === 0 ? 'Studio' : home.bedrooms} />
            <Fact icon={<Bath size={20} />} label="Bathrooms" value={home.bathrooms || '—'} />
            <Fact icon={<Ruler size={20} />} label="Interior" value={home.sqm ? `${home.sqm} m²` : '—'} />
            {home.floor !== undefined && <Fact icon={<Building2 size={20} />} label="Floor" value={home.floor} />}
            <Fact icon={<CalendarDays size={20} />} label={availabilityCaption} value={availabilityDate} />
          </div>

          <section className="b-section">
            <h2 className="b-section-title">About this home</h2>
            <p className="b-detail-summary">{home.summary}</p>
          </section>

          {home.videoUrl && <section className="b-section">
            <h2 className="b-section-title">Video tour</h2>
            <video className="b-video" src={home.videoUrl} poster={home.videoCover} controls preload="metadata" aria-label={`Video tour of ${home.title}`} />
          </section>}

          <section className="b-section">
            <h2 className="b-section-title">Features</h2>
            <div className="b-amenities">{amenities.map((item) => <span key={item.label}>{item.icon}{item.label}</span>)}</div>
          </section>

          {home.rules.length > 0 && <section className="b-section">
            <h2 className="b-section-title">Building &amp; lease notes</h2>
            <ul className="b-rules">{home.rules.map((rule) => <li key={rule}><Check size={15} />{rule}</li>)}</ul>
            <p className="b-fineprint">{home.sampleOnly ? 'Sample information only. Confirm current availability, lease terms, services and fees directly before making a commitment.' : home.localDemo ? 'This listing was created in the local demo and is visible only in this browser. Confirm all details directly.' : 'Confirm rental availability, lease terms, services and fees directly before making a commitment.'}</p>
          </section>}

          <section className="b-section" id="area-overview">
            <h2 className="b-section-title">About {home.neighborhood === 'Other' ? home.area : home.neighborhood}</h2>
            <p className="b-detail-summary">{hood.highlights}</p>
            <dl className="b-metrics">
              <div><dt>Street feel</dt><dd>{hood.noise.split(';')[0]}</dd></div>
              <div><dt>Internet</dt><dd>{hood.internetReliability}</dd></div>
              <div><dt>Power cuts</dt><dd>{hood.powerCuts}</dd></div>
            </dl>
            <p className="b-fineprint"><MapPin size={13} />Area-level context only. The exact property address is not shown. These notes are not live local reports or a safety guarantee.</p>
          </section>
        </div>

        <aside className="b-price-card" aria-label="Monthly rental estimate">
          <span className="b-price-label">{hasExtras ? 'Estimated monthly total' : 'Monthly rent'}</span>
          <strong className="b-price-total">{money(total(home))}</strong>
          <button type="button" className="b-breakdown-toggle" aria-expanded={breakdownOpen} onClick={() => setBreakdownOpen((open) => !open)}>
            {breakdownOpen ? 'Hide' : 'View'} price breakdown<ChevronDown size={15} className={breakdownOpen ? 'is-flipped' : ''} />
          </button>
          {breakdownOpen && <div className="b-breakdown">
            <div><span>Monthly rent</span><strong>{money(home.monthlyRent)}</strong></div>
            {home.monthlyFees > 0 && <div><span>Building fees</span><strong>{money(home.monthlyFees)}</strong></div>}
            {home.utilitiesEstimate > 0 && <div><span>Utilities estimate</span><strong>{money(home.utilitiesEstimate)}</strong></div>}
            <div className="b-breakdown-total"><span>{hasExtras ? 'Estimated total' : 'Monthly rent'}</span><strong>{money(total(home))}</strong></div>
            {home.brokerFee && <div className="b-breakdown-fee"><span>Broker fee</span><strong>{home.brokerFee}</strong></div>}
            <p>{home.localDemo ? 'This local demo is visible only in this browser. Confirm price, building fees, utilities and availability with the broker.' : 'Utility use and provider costs vary; confirm each amount directly.'}</p>
          </div>}
          <div className="b-price-avail"><CalendarDays size={16} /><span><small>{availabilityCaption}</small>{availabilityDate}</span></div>
          <button type="button" className="b-btn b-btn-primary b-btn-block" onClick={() => onTour(home.id)}>Request a viewing<ArrowRight size={16} /></button>
          <a className="b-btn b-btn-ghost b-btn-block" href={whatsappUrl} target="_blank" rel="noopener noreferrer"><FaWhatsapp size={16} />Ask on WhatsApp</a>
          <p className="b-price-foot">{isTestListing ? 'Test listing: opens a private Telegram chat with Muhammad and marks your message as a test request.' : 'Opens a private Telegram chat with Muhammad and a message you can review before sending. He will confirm availability.'}</p>
          <div className="b-broker"><span className="b-broker-mark">MS</span><span><strong>Muhammad S.</strong><small>Your Beyt broker</small></span></div>
        </aside>
      </div>

      {similarHomes.length > 0 && <section className="b-related" aria-labelledby="similar-rentals-title">
        <div className="b-results-head">
          <h2 id="similar-rentals-title" className="b-title">Similar homes</h2>
          <Link href={`/?area=${encodeURIComponent(home.area)}`} className="b-text-button">More in {home.area}<ArrowRight size={14} /></Link>
        </div>
        <div className="b-grid">{similarHomes.map((item) => <ListingCard key={item.id} home={item} saved={saved.includes(item.id)} onSave={onSave} />)}</div>
      </section>}
      <Footer />

      <div className="b-reserve-bar">
        <div><strong>{money(total(home))}</strong><span>{hasExtras ? 'per month, est. total' : 'per month'}</span></div>
        <button type="button" className="b-btn b-btn-primary" onClick={() => onTour(home.id)}>Request a viewing</button>
      </div>

      {photoViewerOpen && <div className="b-lightbox" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPhotoViewerOpen(false); }}>
        <section className="b-lightbox-inner" role="dialog" aria-modal="true" aria-labelledby="detail-photo-title">
          <div className="b-lightbox-head"><h2 id="detail-photo-title">{home.title}</h2><span>{activePhoto + 1} / {photos.length}</span><button type="button" autoFocus className="b-icon-button" aria-label="Close photo viewer" onClick={() => setPhotoViewerOpen(false)}><X size={20} /></button></div>
          <div className="b-lightbox-stage">
            {photos.length > 1 && <button type="button" className="b-lightbox-step is-prev" aria-label="Previous photo" onClick={() => showPhoto(activePhoto - 1)}><ChevronLeft size={24} /></button>}
            {photos.length > 0 && <img src={photos[activePhoto]} alt={`Property view ${activePhoto + 1} of ${home.title}`} />}
            {photos.length > 1 && <button type="button" className="b-lightbox-step is-next" aria-label="Next photo" onClick={() => showPhoto(activePhoto + 1)}><ChevronRight size={24} /></button>}
          </div>
          <div className="b-lightbox-thumbs" role="group" aria-label="Choose a photo">
            {photos.map((src, index) => <button key={`${src}-${index}`} type="button" aria-label={`Show photo ${index + 1}`} aria-pressed={activePhoto === index} className={activePhoto === index ? 'is-active' : ''} onClick={() => showPhoto(index)}><img src={src} alt="" /></button>)}
          </div>
        </section>
      </div>}
    </main>
  );
}

/* ------------------------------------------------------------------ */
/* Viewing request, saved page, enquiry dialog                          */
/* ------------------------------------------------------------------ */

const viewingWindows = [
  { id: 'morning', label: 'Morning', range: '10am – 12pm' },
  { id: 'midday', label: 'Midday', range: '12 – 3pm' },
  { id: 'afternoon', label: 'Afternoon', range: '3 – 6pm' },
  { id: 'evening', label: 'Evening', range: '6 – 8pm' },
] as const;

function upcomingViewingDays(count = 14) {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  return Array.from({ length: count }, (_, index) => {
    const day = new Date(today);
    day.setDate(today.getDate() + index);
    return {
      key: day.toISOString().slice(0, 10),
      weekday: index === 0 ? 'Today' : index === 1 ? 'Tmrw' : day.toLocaleDateString('en-GB', { weekday: 'short' }),
      date: day.getDate(),
      month: day.toLocaleDateString('en-GB', { month: 'short' }),
      full: day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
    };
  });
}

function ViewingRequestModal({ listingId, onClose, homeListings }: { listingId: string | null; onClose: () => void; homeListings: Listing[] }) {
  const days = useMemo(() => upcomingViewingDays(), []);
  const [day, setDay] = useState('');
  const [slot, setSlot] = useState('');
  const home = listingId ? homeListings.find((item) => item.id === listingId) : undefined;
  if (!home) return null;
  const isTestListing = Boolean(home.sampleOnly || home.localDemo);
  const chosenDay = days.find((item) => item.key === day);
  const chosenSlot = viewingWindows.find((item) => item.id === slot);
  const openChat = () => {
    if (!chosenDay || !chosenSlot) return;
    const message = [
      'Hi Muhammad, I would like to arrange a viewing.',
      `Property: ${home.title}`,
      `Area: ${home.area}, Cairo`,
      ...(isTestListing ? ['Listing status: TEST LISTING — details and availability are for testing.'] : []),
      `Estimated monthly total: ${money(total(home))}`,
      `Preferred day: ${chosenDay.full}`,
      `Preferred time: ${chosenSlot.label}, ${chosenSlot.range} (Cairo time)`,
    ].join('\n');
    openBrokerChat(message);
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="b-dialog b-viewing">
        <span className="b-viewing-grip" aria-hidden="true" />
        <DialogHeader className="b-dialog-head">
          <DialogTitle className="b-dialog-title">Request a viewing</DialogTitle>
          <DialogDescription className="b-dialog-desc">Pick a day and a time that suits you. Muhammad will confirm.</DialogDescription>
        </DialogHeader>
        <div className="b-viewing-home">
          <img src={coverImage(home)} alt="" />
          <span><strong>{home.title}</strong><small>{home.area} · {money(total(home))} / mo</small></span>
        </div>
        <fieldset className="b-viewing-group">
          <legend>Day</legend>
          <div className="b-viewing-days" role="radiogroup" aria-label="Preferred day">
            {days.map((item) => (
              <button key={item.key} type="button" role="radio" aria-checked={day === item.key} aria-label={item.full} className={`b-viewing-day${day === item.key ? ' is-active' : ''}`} onClick={() => setDay(item.key)}>
                <small>{item.weekday}</small><strong>{item.date}</strong><small>{item.month}</small>
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="b-viewing-group">
          <legend>Time <span>Cairo time</span></legend>
          <div className="b-viewing-slots" role="radiogroup" aria-label="Preferred time">
            {viewingWindows.map((item) => (
              <button key={item.id} type="button" role="radio" aria-checked={slot === item.id} className={`b-viewing-slot${slot === item.id ? ' is-active' : ''}`} onClick={() => setSlot(item.id)}>
                <strong>{item.label}</strong><small>{item.range}</small>
              </button>
            ))}
          </div>
        </fieldset>
        <div className="b-viewing-footer">
          <button type="button" disabled={!chosenDay || !chosenSlot} className="b-btn b-btn-primary b-btn-block" onClick={openChat}>
            <Send size={16} />{chosenDay && chosenSlot ? `Request ${chosenDay.weekday === 'Tmrw' ? 'tomorrow' : chosenDay.weekday === 'Today' ? 'today' : chosenDay.weekday + ' ' + chosenDay.date}, ${chosenSlot.label.toLowerCase()}` : 'Choose a day and time'}
          </button>
          <p>{isTestListing ? 'Test listing. ' : ''}Opens Telegram so you can review the message before sending.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SavedPage({ saved, onSave, homeListings }: { saved: string[]; onSave: (id: string) => void; homeListings: Listing[] }) {
  const savedHomes = homeListings.filter((home) => saved.includes(home.id));
  return <main className="b-page">
    <section className="b-hero b-hero-compact">
      <span className="b-eyebrow"><Heart size={13} />Saved on this device</span>
      <h1 className="b-display">Your shortlist</h1>
      <p className="b-lede">Keep homes together while you compare location, features and monthly costs.</p>
    </section>
    {savedHomes.length ? <div className="b-grid">{savedHomes.map((home) => <ListingCard key={home.id} home={home} saved onSave={onSave} />)}</div> : <div className="b-empty">
      <span className="b-empty-icon"><Heart size={22} /></span>
      <h2 className="b-title">Nothing saved yet</h2>
      <p>Tap the heart on any home to keep it here for later.</p>
      <Link href="/" className="b-btn b-btn-primary">Explore rentals<ArrowRight size={16} /></Link>
    </div>}
    <Footer />
  </main>;
}

function EnquiryDialog({ open, onOpenChange, location, homeListings }: { open: boolean; onOpenChange: (open: boolean) => void; location: string; homeListings: Listing[] }) {
  const listingId = location.match(/^\/listing\/([^/]+)/)?.[1];
  const listing = listingId ? homeListings.find((home) => home.id === listingId) : undefined;
  const propertyContext = listing
    ? { title: listing.title, area: listing.area, isSample: Boolean(listing.sampleOnly || listing.localDemo) }
    : undefined;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="b-dialog b-dialog-wide telegram-contact-dialog">
        <DialogHeader className="b-dialog-head">
          <DialogTitle className="b-dialog-title">Send an enquiry</DialogTitle>
          <DialogDescription className="b-dialog-desc">
            Tell Muhammad what you’re looking for. You’ll review the draft before sending it in Telegram.
          </DialogDescription>
        </DialogHeader>
        <div className="beyt-about-page telegram-contact-content">
          <ContactWizard
            key={location}
            idPrefix="telegram-contact"
            initialLookingFor={listing ? 'rent' : undefined}
            initialArea={listing?.area}
            initialDetails={
              listing && !listing.sampleOnly && !listing.localDemo
                ? 'I would like to arrange a viewing. Please let me know what times are available.'
                : undefined
            }
            propertyContext={propertyContext}
            onContact={(message) => {
              openBrokerChat(message);
              onOpenChange(false);
            }}
          />
        </div>
        <a className="b-dialog-alt" href={whatsappUrl} target="_blank" rel="noopener noreferrer"><FaWhatsapp size={16} />Prefer WhatsApp? Message Beyt there</a>
      </DialogContent>
    </Dialog>
  );
}

async function apiError(response: Response, fallback: string): Promise<string> {
  try {
    const payload = await response.json() as { error?: unknown };
    if (typeof payload.error === 'string') return payload.error;
  } catch {
    // Use a stable, user-facing fallback for non-JSON responses.
  }
  return fallback;
}

function AdminWorkspace() {
  const [records, setRecords] = useState<ManagedListingRecord[]>([]);
  const [state, setState] = useState<'loading' | 'signed-out' | 'ready' | 'forbidden' | 'error'>('loading');
  const [message, setMessage] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const authResponse = await fetch('/api/auth/user', { credentials: 'include' });
        if (!authResponse.ok) throw new Error('Your sign-in status could not be checked.');
        const auth = await authResponse.json() as { user?: { id: string } | null };
        if (!auth.user) {
          if (!cancelled) setState('signed-out');
          return;
        }

        const response = await fetch('/api/admin/listings', { credentials: 'include' });
        if (response.status === 401) {
          if (!cancelled) setState('signed-out');
          return;
        }
        if (response.status === 403) {
          if (!cancelled) {
            setState('forbidden');
            setMessage('This session cannot manage Beyt listings.');
          }
          return;
        }
        if (response.status === 503) {
          if (!cancelled) {
            setState('forbidden');
            setMessage('Admin access is not configured. Check the project admin settings.');
          }
          return;
        }
        if (!response.ok) throw new Error(await apiError(response, 'Listings could not be loaded.'));
        const data = await response.json() as ManagedListingRecord[];
        if (!cancelled) {
          setRecords(data);
          setState('ready');
        }
      } catch (error) {
        if (!cancelled) {
          setMessage(error instanceof Error ? error.message : 'The dashboard could not be loaded.');
          setState('error');
        }
      }
    };
    void load();
    return () => { cancelled = true; };
  }, []);

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loginBusy) return;
    setLoginBusy(true);
    setLoginError('');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: loginPassword }),
      });
      if (!response.ok) {
        setLoginError(await apiError(response, 'Sign-in failed. Check the password and try again.'));
        return;
      }
      setLoginPassword('');
      window.location.reload();
    } catch {
      setLoginError('Sign-in could not reach the server. Try again.');
    } finally {
      setLoginBusy(false);
    }
  };

  const signOut = async () => {
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
      if (!response.ok) throw new Error('Sign-out failed.');
      window.location.reload();
    } catch {
      setMessage('Sign-out failed. Refresh the page and try again.');
      setState('error');
    }
  };

  const saveRecord = async (record: ManagedListingRecord) => {
    const response = await fetch('/api/admin/listings', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ listing: record.listing, status: record.status }),
    });
    if (!response.ok) throw new Error(await apiError(response, 'The listing could not be saved.'));
    const savedRecord = await response.json() as ManagedListingRecord;
    setRecords((current) => [...current.filter((item) => item.listing.id !== savedRecord.listing.id), savedRecord]);
  };

  const deleteRecord = async (id: string) => {
    const response = await fetch(`/api/admin/listings/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    if (!response.ok) throw new Error(await apiError(response, 'The listing could not be deleted.'));
    setRecords((current) => current.filter((item) => item.listing.id !== id));
  };

  if (state === 'loading') {
    return <main className="admin-workspace"><div className="admin-content"><div className="admin-empty-state"><div className="admin-kicker">Listings workspace</div><h2>Loading your dashboard…</h2></div></div></main>;
  }
  if (state !== 'ready') {
    const signedOut = state === 'signed-out';
    return <main className="admin-workspace">
      <div className="admin-topline"><div className="admin-topline-inner"><div className="admin-brand"><span className="admin-brand-name">Beyt<i /></span><span className="admin-area-label">Admin</span></div></div></div>
      <div className="admin-content admin-auth"><section className="admin-empty-state admin-auth-card">
        <div className="admin-kicker">{signedOut ? 'Admin sign-in' : 'Dashboard access'}</div>
        <h2>{signedOut ? 'Welcome back.' : state === 'forbidden' ? 'Dashboard access needed.' : 'Dashboard unavailable.'}</h2>
        {signedOut ? <>
          <p className="admin-login-account">Admin account: <strong>admin@beyt.com</strong></p>
          <form className="admin-login-form" onSubmit={signIn}>
            <input
              className="sr-only"
              type="email"
              name="username"
              autoComplete="username"
              aria-label="Admin account"
              value="admin@beyt.com"
              readOnly
              tabIndex={-1}
            />
            <label className="admin-login-label" htmlFor="admin-password">Password</label>
            <input
              id="admin-password"
              className="admin-login-input"
              type="password"
              autoComplete="current-password"
              value={loginPassword}
              onChange={(event) => setLoginPassword(event.target.value)}
              required
            />
            {loginError && <p className="admin-login-error" role="alert">{loginError}</p>}
            <button className="admin-primary-button" type="submit" disabled={loginBusy || loginPassword.length === 0}>
              {loginBusy ? 'Signing in…' : 'Sign in'} <ArrowRight size={15} />
            </button>
          </form>
        </> : <p>{message}</p>}
        {state === 'error' && <button className="admin-secondary-button" onClick={() => window.location.reload()}>Try again</button>}
      </section></div>
    </main>;
  }
  return <AdminPanel listings={records} onSave={saveRecord} onDelete={deleteRecord} onLogout={signOut} />;
}


function App() {
  const [saved, setSaved] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('veh-saved') || '[]') as string[]; } catch { return []; } });
  const [location, setLocation] = useLocation();
  const [isTelegramMiniApp, setIsTelegramMiniApp] = useState(() => Boolean(window.Telegram?.WebApp?.initData));
  const [homeListings, setHomeListings] = useState<Listing[]>([]);
  const [listingsLoaded, setListingsLoaded] = useState(false);
  const [listingError, setListingError] = useState('');
  const [tourListing, setTourListing] = useState<string | null>(null);
  const [enquiryOpen, setEnquiryOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadListings = async () => {
      try {
        const response = await fetch('/api/listings');
        if (!response.ok) throw new Error('Published listings could not be loaded.');
        const data = await response.json() as Listing[];
        if (!cancelled) {
          setHomeListings(data.map((listing) => ({
            ...listing,
            images: listing.images.map((image) => mediaUrl(image)),
            videoCover: mediaUrl(listing.videoCover),
            videoUrl: mediaUrl(listing.videoId),
          })));
          setListingError('');
        }
      } catch {
        if (!cancelled) setListingError('Please refresh the page to try again.');
      } finally {
        if (!cancelled) setListingsLoaded(true);
      }
    };
    void loadListings();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const webApp = window.Telegram?.WebApp;
    if (!webApp?.initData) return;
    webApp.ready();
    webApp.expand();
    if (webApp.isVersionAtLeast?.('6.1')) {
      webApp.setHeaderColor?.('#f7f4ee');
      webApp.setBackgroundColor?.('#f7f4ee');
    }
    setIsTelegramMiniApp(true);
  }, []);
  useEffect(() => {
    const webApp = window.Telegram?.WebApp;
    const backButton = webApp?.isVersionAtLeast?.('6.1') ? webApp.BackButton : undefined;
    if (!isTelegramMiniApp || !backButton) return;
    if (location === '/') {
      backButton.hide();
      return;
    }
    const goHome = () => setLocation('/');
    backButton.onClick(goHome);
    backButton.show();
    return () => {
      backButton.offClick(goHome);
      backButton.hide();
    };
  }, [isTelegramMiniApp, location, setLocation]);
  useEffect(() => {
    if (isTelegramMiniApp && location === '/admin') setLocation('/');
  }, [isTelegramMiniApp, location, setLocation]);

  const toggleSaved = (id: string) => setSaved((current) => {
    const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
    localStorage.setItem('veh-saved', JSON.stringify(next));
    return next;
  });
  const isAdminRoute = location === '/admin' || location.startsWith('/admin/');
  const isListingRoute = location.startsWith('/listing/');
  const savedCount = homeListings.filter((home) => saved.includes(home.id)).length;
  return <div className={`app-shell b-shell${isTelegramMiniApp ? ' telegram-miniapp-shell' : ''}${isListingRoute ? ' is-listing' : ''}`}>
    {!isAdminRoute && <Header location={location} savedCount={savedCount} isTelegramMiniApp={isTelegramMiniApp} onEnquire={() => setEnquiryOpen(true)} />}
    <Switch>
      <Route path="/" component={() => <HomePage saved={saved} onSave={toggleSaved} homeListings={homeListings} listingError={listingError} />} />
      <Route path="/listing/:id" component={() => <ListingPage saved={saved} onSave={toggleSaved} onTour={setTourListing} homeListings={homeListings} loaded={listingsLoaded} />} />
      <Route path="/saved" component={() => <SavedPage saved={saved} onSave={toggleSaved} homeListings={homeListings} />} />
      <Route path="/about" component={() => <AboutPage onContact={openBrokerChat} />} />
      <Route path="/neighbourhoods" component={() => <AboutPage onContact={openBrokerChat} />} />
      <Route path="/admin" component={() => isTelegramMiniApp ? <main className="b-page"><div className="b-empty b-empty-page"><h1 className="b-title">Property workspace</h1><p>Property management is not available inside the renter Mini App.</p></div></main> : <AdminWorkspace />} />
      <Route><main className="b-page"><div className="b-empty b-empty-page"><span className="b-eyebrow">Page not found</span><h1 className="b-title">Let’s find the way back.</h1><Link href="/" className="b-btn b-btn-primary">Return to explore<ArrowRight size={16} /></Link></div></main></Route>
    </Switch>
    {!isAdminRoute && !isListingRoute && <TabBar location={location} savedCount={savedCount} />}
    {!isAdminRoute && <EnquiryDialog open={enquiryOpen} onOpenChange={setEnquiryOpen} location={location} homeListings={homeListings} />}
    {tourListing && <ViewingRequestModal key={tourListing} listingId={tourListing} onClose={() => setTourListing(null)} homeListings={homeListings} />}
  </div>;
}

export default App;
