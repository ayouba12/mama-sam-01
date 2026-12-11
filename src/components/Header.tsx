import React, { useState, useEffect, useRef } from 'react';
import {
  ShoppingBag,
  Search,
  Phone,
  X,
  Menu,
  Bell,
  BellRing,
  User,
  MapPin,
  Clock,
  ChevronRight,
  Tag,
  Sparkles,
  UtensilsCrossed,
  LayoutGrid,
  Fingerprint,
  Star,
  Store
} from 'lucide-react';
import { CustomerAccount, StoreSettings } from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { BrandLogo } from './BrandLogo';

interface HeaderProps {
  settings: StoreSettings;
  cartCount: number;
  onOpenCart: () => void;
  onOpenAdmin?: () => void;
  onOpenBiometrics: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onNavigateSection: (sectionId: string) => void;
  onOpenNotifications?: () => void;
  isPushSubscribed?: boolean;
  canInstallPWA?: boolean;
  isIOSPWA?: boolean;
  onInstallPWA?: () => Promise<boolean>;
  customer?: CustomerAccount | null;
  customerUnreadCount?: number;
  onOpenCustomerPortal?: (tab?: 'orders' | 'notifications' | 'messages' | 'profile') => void;
}

export const Header: React.FC<HeaderProps> = ({
  settings,
  cartCount,
  onOpenCart,
  onOpenBiometrics,
  searchQuery,
  onSearchChange,
  onNavigateSection,
  onOpenNotifications,
  isPushSubscribed = false,
  canInstallPWA = false,
  isIOSPWA = false,
  onInstallPWA,
  customer = null,
  customerUnreadCount = 0,
  onOpenCustomerPortal
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileHeaderVisible, setMobileHeaderVisible] = useState(true);
  const [localSearch, setLocalSearch] = useState(searchQuery);
  const lastScrollYRef = useRef(0);
  const debounceTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setLocalSearch(searchQuery);
  }, [searchQuery]);

  const handleSearchInput = (value: string) => {
    setLocalSearch(value);
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      onSearchChange(value);
    }, 160);
  };

  const handleClearSearchInput = () => {
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
    }
    setLocalSearch('');
    onSearchChange('');
    searchInputRef.current?.focus();
  };

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let ticking = false;

    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const currentScrollY = window.scrollY;
          const prevScrollY = lastScrollYRef.current;
          const delta = currentScrollY - prevScrollY;

          if (currentScrollY <= 28) {
            setMobileHeaderVisible(true);
          } else if (delta > 10 && currentScrollY > 64) {
            setMobileHeaderVisible(false);
          } else if (delta < -6) {
            setMobileHeaderVisible(true);
          }

          lastScrollYRef.current = currentScrollY;
          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileMenuOpen]);

  const navigateAndClose = (sectionId: string) => {
    setMobileMenuOpen(false);
    onNavigateSection(sectionId);
  };

  const cleanPhoneHref = `tel:${settings.phone1.replace(/\s+/g, '')}`;

  const mobileQuickLinks: Array<{
    id: string;
    label: string;
    onClick: () => void;
    tone: 'offer' | 'new' | 'service' | 'default';
  }> = [
    {
      id: 'offers',
      label: 'Offerte',
      onClick: () => onNavigateSection('special-offers-section'),
      tone: 'offer'
    },
    {
      id: 'new',
      label: 'Nuovi Arrivi',
      onClick: () => onNavigateSection('new-arrivals-section'),
      tone: 'new'
    },
    {
      id: 'catalog',
      label: 'Alimentari',
      onClick: () => onNavigateSection('products-section'),
      tone: 'default'
    },
    {
      id: 'categories',
      label: 'Categorie',
      onClick: () => onNavigateSection('categories-section'),
      tone: 'default'
    },
    {
      id: 'recipes',
      label: 'Ricette',
      onClick: () => onNavigateSection('recipes-section'),
      tone: 'default'
    },
    {
      id: 'biometrics',
      label: 'NIN & BVN',
      onClick: onOpenBiometrics,
      tone: 'service'
    },
    {
      id: 'location',
      label: 'Dove Siamo',
      onClick: () => onNavigateSection('location-section'),
      tone: 'default'
    },
    {
      id: 'reviews',
      label: 'Recensioni',
      onClick: () => onNavigateSection('reviews-section'),
      tone: 'default'
    }
  ];

  const topAnnouncementBar = settings.announcementActive ? (
    <div className="bg-[#f59e0b] text-[#1c1917] text-[11px] sm:text-[13px] font-semibold py-1 sm:py-1.5 px-3 sm:px-4 text-center tracking-tight">
      <p className="max-w-7xl mx-auto truncate sm:whitespace-normal">
        {settings.announcement}
      </p>
    </div>
  ) : null;

  const topInfoStrip = (
    <div className="bg-[#124b2e] text-emerald-50 text-xs py-1 sm:py-1.5 px-3.5 sm:px-6">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
        <div className="flex sm:hidden items-center gap-1.5 text-[11px] font-medium text-emerald-100 truncate">
          <MapPin className="w-3 h-3 text-emerald-300 shrink-0" />
          <span className="truncate">Via Ugo Bassi 104 · Ritiro ~30m</span>
        </div>

        <div className="hidden sm:flex items-center gap-3 text-xs">
          <span className="font-medium text-emerald-200">
            Lun–Sab: {settings.hoursMonSat.replace(/\s*\(.*?\)\s*/g, '').replace(/\s*-\s*/g, '–')} · Dom: {settings.hoursSun.replace(/\s*\(.*?\)\s*/g, '').replace(/\s*-\s*/g, '–')}
          </span>
          <span className="text-emerald-400 hidden md:inline">·</span>
          <span className="hidden md:inline text-emerald-200">
            Via Ugo Bassi 104, Messina
          </span>
        </div>

        <a
          href={cleanPhoneHref}
          className="flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-emerald-100 hover:text-white transition-colors shrink-0 whitespace-nowrap"
          aria-label={`Chiama ${settings.phone1}`}
        >
          <Phone className="w-3 h-3 text-emerald-300 shrink-0" />
          <span className="tabular-nums">{settings.phone1}</span>
        </a>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile top utility strips scroll naturally away to maximize sticky catalog space */}
      <div className="lg:hidden">
        {topAnnouncementBar}
        {topInfoStrip}
      </div>

      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-stone-200/90 shadow-xs pt-[env(safe-area-inset-top)] lg:pt-0">
        {/* Desktop top utility strips remain part of sticky header on lg+ */}
        <div className="hidden lg:block">
          {topAnnouncementBar}
          {topInfoStrip}
        </div>

        {/* 3. Main Brand & Navigation Bar */}
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 pt-2 pb-2 sm:py-3.5">
          <div className="flex items-center justify-between gap-2 sm:gap-4">
            {/* Brand Mark */}
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="flex items-center gap-2 sm:gap-3 text-left cursor-pointer group select-none min-w-0 shrink focus-visible:outline-2 focus-visible:outline-[#124b2e] rounded-xl"
              aria-label="Mama Sam Mini Market — Torna in cima"
            >
              <BrandLogo className="w-10 h-10 sm:w-12 sm:h-12 group-hover:scale-[1.03] transition-transform" priority />
              <span className="min-w-0">
                <span className="block font-serif-display font-extrabold text-[20px] sm:text-[26px] tracking-tight text-[#124b2e] leading-none group-hover:text-emerald-900 transition-colors whitespace-nowrap">
                  MAMA SAM
                </span>
                <span className="block text-[8.5px] sm:text-[10px] font-bold tracking-[0.12em] sm:tracking-[0.16em] text-[#1e293b] uppercase mt-0.5 truncate max-w-[138px] sm:max-w-none">
                  Mini Market Africano &amp; Caraibico
                </span>
              </span>
            </button>

            {/* Desktop Nav Links (Preserved for lg+) */}
            <nav className="hidden lg:flex items-center gap-6 text-[13px] font-medium text-slate-700">
              <button
                onClick={() => onNavigateSection('special-offers-section')}
                className="hover:text-rose-600 text-rose-700 font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-rose-600"></span>
                Offerte
              </button>
              <button
                onClick={() => onNavigateSection('new-arrivals-section')}
                className="hover:text-[#124b2e] text-emerald-800 font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
                Nuovi Arrivi
              </button>
              <button
                onClick={() => onNavigateSection('products-section')}
                className="hover:text-[#124b2e] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Alimentari
              </button>
              <button
                onClick={() => onNavigateSection('categories-section')}
                className="hover:text-[#124b2e] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Categorie
              </button>
              <button
                onClick={() => onNavigateSection('recipes-section')}
                className="hover:text-[#124b2e] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Ricette
              </button>
              <button
                onClick={onOpenBiometrics}
                className="hover:text-[#124b2e] text-[#124b2e] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
                Sportello NIN &amp; BVN
              </button>
              <button
                onClick={() => onNavigateSection('location-section')}
                className="hover:text-[#124b2e] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Dove Siamo
              </button>
              <button
                onClick={() => onNavigateSection('reviews-section')}
                className="hover:text-[#124b2e] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Recensioni
              </button>
            </nav>

            {/* Right Action Controls (Mobile-first 44px touch targets, uncluttered on <sm) */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
              {onInstallPWA && (
                <PWAInstallButton canInstall={canInstallPWA} isIOS={isIOSPWA} onInstall={onInstallPWA} variant="header" />
              )}

              {onOpenNotifications && (
                <button
                  type="button"
                  onClick={onOpenNotifications}
                  className={`hidden sm:inline-flex items-center justify-center p-2 rounded-lg border transition-colors cursor-pointer relative ${
                    isPushSubscribed
                      ? 'bg-emerald-50 border-emerald-300 text-[#124b2e] hover:bg-emerald-100'
                      : 'bg-white border-stone-200 text-slate-600 hover:text-[#124b2e] hover:border-emerald-300'
                  }`}
                  title={isPushSubscribed ? 'Notifiche attive — Gestisci preferenze' : 'Attiva notifiche per nuovi arrivi e cambi orari'}
                  aria-label="Preferenze notifiche"
                >
                  {isPushSubscribed ? (
                    <BellRing className="w-4 h-4 text-[#124b2e]" />
                  ) : (
                    <Bell className="w-4 h-4" />
                  )}
                </button>
              )}

              {onOpenCustomerPortal && (
                <button
                  type="button"
                  onClick={() => onOpenCustomerPortal(customer && customerUnreadCount > 0 ? 'notifications' : 'orders')}
                  className={`relative inline-flex items-center justify-center gap-1.5 min-w-[44px] h-10 sm:h-auto sm:min-w-0 px-2.5 sm:px-3 sm:py-2 rounded-xl sm:rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 active:scale-[0.97] ${
                    customer
                      ? 'bg-emerald-50 border-emerald-300 text-[#124b2e] hover:bg-emerald-100'
                      : 'bg-white border-stone-200 text-slate-700 hover:text-[#124b2e] hover:border-emerald-300'
                  }`}
                  title={customer ? `Account Cliente (${customer.phone})` : 'Accedi o Registrati con il tuo numero'}
                  aria-label={customer ? `Area Cliente (${customer.displayName || customer.phone})` : 'Area Cliente'}
                >
                  <User className="w-[18px] h-[18px] sm:w-4 sm:h-4 text-[#124b2e] shrink-0" />
                  <span className="hidden sm:inline max-w-[110px] truncate">
                    {customer ? (customer.displayName || 'Area Cliente') : 'Area Cliente'}
                  </span>
                  {customerUnreadCount > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold tabular-nums">
                      {customerUnreadCount}
                    </span>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={onOpenCart}
                className="inline-flex items-center justify-center gap-1.5 sm:gap-2 min-w-[44px] h-10 sm:h-auto px-3 sm:px-4 sm:py-2 bg-[#124b2e] hover:bg-[#0e3b24] active:bg-[#0a2e1c] text-white rounded-xl sm:rounded-lg font-semibold text-xs sm:text-sm shadow-xs transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap shrink-0"
                aria-label={`Apri carrello, ${cartCount} ${cartCount === 1 ? 'articolo' : 'articoli'}`}
              >
                <ShoppingBag className="w-[18px] h-[18px] sm:w-4 sm:h-4 text-emerald-300 shrink-0" />
                <span className="sm:hidden tabular-nums font-bold text-xs">{cartCount}</span>
                <span className="hidden sm:inline font-semibold tabular-nums">
                  {cartCount} {cartCount === 1 ? 'Articolo' : 'Articoli'}
                </span>
              </button>

              {/* Mobile Menu Drawer Toggle */}
              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                className="lg:hidden relative inline-flex items-center justify-center min-w-[44px] h-10 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 active:bg-stone-100 text-slate-800 transition-colors active:scale-[0.97] cursor-pointer shrink-0"
                aria-label={mobileMenuOpen ? 'Chiudi menu' : 'Apri menu di navigazione'}
                aria-expanded={mobileMenuOpen}
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                {(canInstallPWA || isIOSPWA) && !mobileMenuOpen && (
                  <span className="sm:hidden absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-600" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* 4. Mobile-First Thumb Search Bar (collapses smoothly on scroll while keeping brand, profile, cart & hamburger header reachable) */}
          <div
            className={`overflow-hidden transition-all duration-200 ease-out lg:mt-3 lg:max-h-20 lg:opacity-100 ${
              !mobileHeaderVisible && !mobileMenuOpen && !localSearch
                ? 'max-h-0 mt-0 opacity-0 lg:max-h-20 lg:mt-3 lg:opacity-100'
                : 'max-h-16 mt-2 opacity-100'
            }`}
          >
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                enterKeyHint="search"
                value={localSearch}
                onChange={(e) => handleSearchInput(e.target.value)}
                placeholder="Cerca yam, platani, garri, spezie..."
                aria-label="Cerca prodotti nel catalogo"
                className="w-full h-10 sm:h-auto pl-10 pr-11 sm:py-2 bg-stone-100/80 hover:bg-stone-100 focus:bg-white text-base sm:text-sm border border-stone-200/90 focus:border-[#124b2e] rounded-xl sm:rounded-lg outline-hidden text-slate-900 transition-colors shadow-2xs placeholder:text-slate-400 [&::-webkit-search-cancel-button]:hidden"
              />
              {localSearch && (
                <button
                  type="button"
                  onClick={handleClearSearchInput}
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-lg cursor-pointer"
                  title="Cancella ricerca"
                  aria-label="Cancella ricerca"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* 5. Mobile Fast 1-Tap Horizontal Category/Section Rail */}
          <nav
            aria-label="Accesso rapido sezioni"
            className="lg:hidden -mx-3.5 px-3.5 mt-2 pt-2 border-t border-stone-100 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
          >
            {mobileQuickLinks.map((item) => {
              const toneClass =
                item.tone === 'offer'
                  ? 'bg-rose-50/90 border-rose-200/80 text-rose-800 hover:bg-rose-100/80'
                  : item.tone === 'new' || item.tone === 'service'
                    ? 'bg-emerald-50/90 border-emerald-200/80 text-[#124b2e] hover:bg-emerald-100/80'
                    : 'bg-stone-50 border-stone-200/80 text-slate-700 hover:bg-stone-100';

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-semibold transition-transform active:scale-[0.96] cursor-pointer ${toneClass}`}
                >
                  {item.tone === 'offer' && (
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-600 shrink-0" aria-hidden="true" />
                  )}
                  {(item.tone === 'new' || item.tone === 'service') && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0" aria-hidden="true" />
                  )}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Mobile Touch Navigation Sheet (Outside <header> to avoid transform stacking issues) */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end sm:items-end"
          role="dialog"
          aria-modal="true"
          aria-label="Menu di navigazione Mama Sam"
        >
          {/* Backdrop */}
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-stone-950/50 backdrop-blur-xs transition-opacity"
            aria-hidden="true"
          />

          {/* Slide-Up Mobile Bottom Sheet */}
          <div className="relative z-10 w-full sm:max-w-md sm:h-full bg-[#fbfbf9] rounded-t-3xl sm:rounded-none shadow-2xl border-t sm:border-t-0 sm:border-l border-stone-200 max-h-[88vh] sm:max-h-none flex flex-col animate-slide-up-mobile overflow-hidden">
            {/* Drag affordance on mobile */}
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
              <span className="w-10 h-1 rounded-full bg-stone-300" aria-hidden="true" />
            </div>

            {/* Sheet Header */}
            <div className="px-4 py-3 border-b border-stone-200/80 bg-white flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <BrandLogo className="w-10 h-10" />
                <div className="min-w-0">
                  <p className="font-serif-display font-extrabold text-lg text-[#124b2e] leading-tight">
                    MAMA SAM
                  </p>
                  <p className="text-[11px] font-medium text-slate-500 truncate">
                    Mini Market · Via Ugo Bassi 104, Messina
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl bg-stone-100 hover:bg-stone-200 active:scale-[0.96] text-slate-700 cursor-pointer"
                aria-label="Chiudi menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
              {/* Account Card */}
              {onOpenCustomerPortal && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenCustomerPortal(customer && customerUnreadCount > 0 ? 'notifications' : 'orders');
                  }}
                  className="w-full p-3.5 rounded-2xl bg-[#124b2e] text-white flex items-center justify-between gap-3 shadow-xs active:scale-[0.99] transition-transform cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-emerald-800/80 flex items-center justify-center shrink-0">
                      <User className="w-5 h-5 text-emerald-200" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold truncate">
                        {customer ? (customer.displayName || customer.phone) : 'Area Cliente'}
                      </p>
                      <p className="text-xs text-emerald-200 truncate">
                        {customer ? 'Ordini, notifiche e chat con il negozio' : 'Accedi o registrati solo con numero'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {customerUnreadCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-xs font-extrabold tabular-nums">
                        {customerUnreadCount}
                      </span>
                    )}
                    <ChevronRight className="w-4 h-4 text-emerald-200" />
                  </div>
                </button>
              )}

              {/* Quick Utilities Grid */}
              <div className="grid grid-cols-2 gap-2.5">
                <a
                  href={cleanPhoneHref}
                  onClick={() => setMobileMenuOpen(false)}
                  className="min-h-[52px] px-3.5 py-2.5 rounded-xl bg-white border border-stone-200 hover:border-emerald-300 flex items-center gap-2.5 text-slate-800 active:scale-[0.98] transition-transform"
                >
                  <Phone className="w-4 h-4 text-[#124b2e] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold leading-tight">Chiama Ora</p>
                    <p className="text-[11px] text-slate-500 tabular-nums truncate">{settings.phone1}</p>
                  </div>
                </a>

                {onOpenNotifications && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenNotifications();
                    }}
                    className={`min-h-[52px] px-3.5 py-2.5 rounded-xl border flex items-center gap-2.5 text-left active:scale-[0.98] transition-transform cursor-pointer ${
                      isPushSubscribed
                        ? 'bg-emerald-50 border-emerald-300 text-[#124b2e]'
                        : 'bg-white border-stone-200 text-slate-800'
                    }`}
                  >
                    {isPushSubscribed ? (
                      <BellRing className="w-4 h-4 text-[#124b2e] shrink-0" />
                    ) : (
                      <Bell className="w-4 h-4 text-slate-600 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-tight">Notifiche</p>
                      <p className="text-[11px] opacity-80 truncate">
                        {isPushSubscribed ? 'Avvisi attivi' : 'Nuovi arrivi'}
                      </p>
                    </div>
                  </button>
                )}

                {onInstallPWA && (canInstallPWA || isIOSPWA) && (
                  <PWAInstallButton
                    canInstall={canInstallPWA}
                    isIOS={isIOSPWA}
                    onInstall={onInstallPWA}
                    variant="drawer"
                    onAfterPrompt={() => setMobileMenuOpen(false)}
                  />
                )}
              </div>

              {/* Navigation Sections */}
              <div>
                <p className="text-xs font-semibold text-slate-500 px-1 mb-2">
                  Esplora il Negozio
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => navigateAndClose('special-offers-section')}
                    className="min-h-[52px] px-3 py-2.5 rounded-xl bg-rose-50/80 border border-rose-200/80 text-rose-800 font-semibold text-xs flex items-center gap-2.5 text-left active:scale-[0.97] transition-transform cursor-pointer"
                  >
                    <Tag className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>Offerte Speciali</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateAndClose('new-arrivals-section')}
                    className="min-h-[52px] px-3 py-2.5 rounded-xl bg-emerald-50/80 border border-emerald-200/80 text-[#124b2e] font-semibold text-xs flex items-center gap-2.5 text-left active:scale-[0.97] transition-transform cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>Nuovi Arrivi</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateAndClose('products-section')}
                    className="min-h-[52px] px-3 py-2.5 rounded-xl bg-white border border-stone-200 text-slate-800 font-semibold text-xs flex items-center gap-2.5 text-left active:scale-[0.97] transition-transform cursor-pointer"
                  >
                    <Store className="w-4 h-4 text-[#124b2e] shrink-0" />
                    <span>Tutti gli Alimentari</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateAndClose('categories-section')}
                    className="min-h-[52px] px-3 py-2.5 rounded-xl bg-white border border-stone-200 text-slate-800 font-semibold text-xs flex items-center gap-2.5 text-left active:scale-[0.97] transition-transform cursor-pointer"
                  >
                    <LayoutGrid className="w-4 h-4 text-[#124b2e] shrink-0" />
                    <span>Categorie</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateAndClose('recipes-section')}
                    className="min-h-[52px] px-3 py-2.5 rounded-xl bg-white border border-stone-200 text-slate-800 font-semibold text-xs flex items-center gap-2.5 text-left active:scale-[0.97] transition-transform cursor-pointer"
                  >
                    <UtensilsCrossed className="w-4 h-4 text-[#124b2e] shrink-0" />
                    <span>Ricette Tradizionali</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenBiometrics();
                    }}
                    className="min-h-[52px] px-3 py-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-[#124b2e] font-semibold text-xs flex items-center gap-2.5 text-left active:scale-[0.97] transition-transform cursor-pointer"
                  >
                    <Fingerprint className="w-4 h-4 text-[#124b2e] shrink-0" />
                    <span>Sportello NIN &amp; BVN</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateAndClose('location-section')}
                    className="min-h-[52px] px-3 py-2.5 rounded-xl bg-white border border-stone-200 text-slate-800 font-semibold text-xs flex items-center gap-2.5 text-left active:scale-[0.97] transition-transform cursor-pointer"
                  >
                    <MapPin className="w-4 h-4 text-[#124b2e] shrink-0" />
                    <span>Dove Siamo</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateAndClose('reviews-section')}
                    className="min-h-[52px] px-3 py-2.5 rounded-xl bg-white border border-stone-200 text-slate-800 font-semibold text-xs flex items-center gap-2.5 text-left active:scale-[0.97] transition-transform cursor-pointer"
                  >
                    <Star className="w-4 h-4 text-amber-500 shrink-0" />
                    <span>Recensioni Clienti</span>
                  </button>
                </div>
              </div>

              {/* Store Hours Footer Card */}
              <div className="p-3.5 rounded-2xl bg-stone-100/80 border border-stone-200/70 text-xs text-slate-600 space-y-1.5">
                <div className="flex items-center gap-2 font-semibold text-slate-800">
                  <Clock className="w-3.5 h-3.5 text-[#124b2e] shrink-0" />
                  <span>Orari di Apertura</span>
                </div>
                <p>
                  Lun–Sab: <span className="font-semibold text-slate-800 tabular-nums">{settings.hoursMonSat}</span> · Dom:{' '}
                  <span className="font-semibold text-slate-800 tabular-nums">{settings.hoursSun}</span>
                </p>
                <p className="text-[11px] text-slate-500">
                  Via Ugo Bassi 104, 98123 Messina — Ritiro rapido in negozio (~30 min)
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

