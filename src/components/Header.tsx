import React, { useState, useEffect, useRef } from 'react';
import { 
  ShoppingBag, 
  Search, 
  Phone, 
  X, 
  Menu,
  Bell,
  BellRing,
  User
} from 'lucide-react';
import { CustomerAccount, StoreSettings } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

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
  onInstallPWA?: () => Promise<boolean>;
  customer?: CustomerAccount | null;
  customerUnreadCount?: number;
  onOpenCustomerPortal?: (tab?: 'orders' | 'notifications' | 'messages' | 'profile') => void;
}

export const Header: React.FC<HeaderProps> = ({
  settings,
  cartCount,
  onOpenCart,
  onOpenAdmin,
  onOpenBiometrics,
  searchQuery,
  onSearchChange,
  onNavigateSection,
  onOpenNotifications,
  isPushSubscribed = false,
  canInstallPWA = false,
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

          // Always visible near top of page
          if (currentScrollY <= 20) {
            setMobileHeaderVisible(true);
          } else if (delta > 8) {
            // Scrolling down -> hide header in mobile mode
            setMobileHeaderVisible(false);
          } else if (delta < -8) {
            // Scrolling up -> show header again in mobile mode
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

  return (
    <header 
      className={`sticky top-0 z-40 bg-white border-b border-stone-200 shadow-xs transition-transform duration-300 ease-in-out will-change-transform ${
        !mobileHeaderVisible && !mobileMenuOpen ? '-translate-y-full lg:translate-y-0' : 'translate-y-0'
      }`}
    >
      {/* 1. Yellow Announcement Bar (matching screenshot top amber strip) */}
      {settings.announcementActive && (
        <div className="bg-[#f59e0b] text-[#1c1917] text-xs sm:text-[13px] font-semibold py-1.5 px-4 text-center tracking-tight flex items-center justify-center gap-2">
          <span>{settings.announcement}</span>
        </div>
      )}

      {/* 2. Top Dark Green Info Strip */}
      <div className="bg-[#124b2e] text-emerald-50 text-xs py-1.5 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3 text-[11px] sm:text-xs">
            <span className="font-medium text-emerald-200">
              Lun–Sab: {settings.hoursMonSat.split(' ')[0]}–{settings.hoursMonSat.split(' ')[3]} · Dom: {settings.hoursSun.split(' ')[0]}–{settings.hoursSun.split(' ')[3]}
            </span>
            <span className="text-emerald-400 hidden md:inline">·</span>
            <span className="hidden md:inline text-emerald-200">
              Via Ugo Bassi 104, Messina
            </span>
          </div>

          <div className="flex items-center gap-4 text-[11px] sm:text-xs">
            <a 
              href={`tel:${settings.phone1.replace(/\s+/g, '')}`} 
              className="flex items-center gap-1 font-medium hover:text-white transition-colors"
            >
              <Phone className="w-3 h-3 text-emerald-300" />
              <span>{settings.phone1}</span>
            </a>
          </div>
        </div>
      </div>

      {/* 3. Main Brand & Nav Bar */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 sm:py-3.5">
        <div className="flex items-center justify-between gap-4">
          
          {/* Logo */}
          <div 
            onClick={() => { window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            className="cursor-pointer group select-none"
          >
            <div className="flex items-baseline gap-1.5">
              <span className="font-serif-display font-extrabold text-2xl sm:text-[28px] tracking-tight text-[#124b2e] leading-none group-hover:text-emerald-900 transition-colors">
                MAMA SAM
              </span>
            </div>
            <p className="text-[9.5px] sm:text-[10px] font-bold tracking-[0.16em] text-[#1e293b] uppercase mt-0.5">
              Mini Market Africano &amp; Caraibico
            </p>
          </div>

          {/* Desktop Nav Links */}
          <nav className="hidden lg:flex items-center gap-6 text-[13px] font-medium text-slate-700">
            <button 
              onClick={() => onNavigateSection('special-offers-section')}
              className="hover:text-rose-600 text-rose-700 font-semibold flex items-center gap-1 transition-colors cursor-pointer"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-rose-600"></span>
              Offerte
            </button>
            <button 
              onClick={() => onNavigateSection('new-arrivals-section')}
              className="hover:text-[#124b2e] text-emerald-800 font-semibold flex items-center gap-1 transition-colors cursor-pointer"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
              Nuovi Arrivi
            </button>
            <button 
              onClick={() => onNavigateSection('products-section')}
              className="hover:text-[#124b2e] transition-colors cursor-pointer"
            >
              Alimentari
            </button>
            <button 
              onClick={() => onNavigateSection('categories-section')}
              className="hover:text-[#124b2e] transition-colors cursor-pointer"
            >
              Categorie
            </button>
            <button 
              onClick={() => onNavigateSection('recipes-section')}
              className="hover:text-[#124b2e] transition-colors cursor-pointer"
            >
              Ricette
            </button>
            <button 
              onClick={onOpenBiometrics}
              className="hover:text-[#124b2e] text-[#124b2e] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
              Sportello NIN &amp; BVN
            </button>
            <button 
              onClick={() => onNavigateSection('location-section')}
              className="hover:text-[#124b2e] transition-colors cursor-pointer"
            >
              Dove Siamo
            </button>
            <button 
              onClick={() => onNavigateSection('reviews-section')}
              className="hover:text-[#124b2e] transition-colors cursor-pointer"
            >
              Recensioni
            </button>
          </nav>

          {/* Right Action Island: Notifications, Install & Shopping Bag */}
          <div className="flex items-center gap-2 sm:gap-2.5">
            {onInstallPWA && (
              <PWAInstallButton canInstall={canInstallPWA} onInstall={onInstallPWA} variant="header" />
            )}

            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                className={`p-2 rounded-lg border transition-colors cursor-pointer relative ${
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
                className={`relative flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  customer
                    ? 'bg-emerald-50 border-emerald-300 text-[#124b2e] hover:bg-emerald-100'
                    : 'bg-white border-stone-200 text-slate-700 hover:text-[#124b2e] hover:border-emerald-300'
                }`}
                title={customer ? `Account Cliente (${customer.phone})` : 'Accedi o Registrati con il tuo numero'}
                aria-label="Area Cliente"
              >
                <User className="w-4 h-4 text-[#124b2e]" />
                <span className="hidden sm:inline max-w-[110px] truncate">
                  {customer ? (customer.displayName || 'Area Cliente') : 'Area Cliente'}
                </span>
                {customerUnreadCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-extrabold tabular-nums">
                    {customerUnreadCount}
                  </span>
                )}
              </button>
            )}

            <button
              onClick={onOpenCart}
              className="flex items-center gap-2 px-3.5 sm:px-4 py-2 bg-[#124b2e] hover:bg-[#0e3b24] text-white rounded-lg font-medium text-xs sm:text-sm shadow-xs transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-4 h-4 text-emerald-300" />
              <span className="font-semibold">{cartCount} {cartCount === 1 ? 'Articolo' : 'Articoli'}</span>
            </button>

            {/* Mobile Menu Toggle */}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2 text-slate-700 hover:text-slate-900 rounded-lg border border-slate-200"
              aria-label="Menu di navigazione"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>

        </div>

        {/* 4. Search Bar (Full Width under Nav) */}
        <div className="mt-3">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={localSearch}
              onChange={(e) => handleSearchInput(e.target.value)}
              placeholder="Cerca yam, platani, garri, olio di palma, carne di capra, zobo..."
              className="w-full pl-10 pr-9 py-2 bg-stone-50 hover:bg-stone-100/70 focus:bg-white text-base sm:text-sm border border-stone-200 focus:border-[#124b2e] rounded-lg outline-hidden text-slate-900 transition-colors shadow-2xs placeholder:text-slate-400"
            />
            {localSearch && (
              <button
                onClick={handleClearSearchInput}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                title="Cancella ricerca"
                aria-label="Cancella ricerca"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Mobile dropdown menu with fast fluid animation */}
        {mobileMenuOpen && (
          <div className="lg:hidden mt-3 pt-3 border-t border-slate-100 flex flex-col gap-1 text-sm font-medium text-slate-700 animate-slide-up-mobile">
            <button 
              onClick={() => { onNavigateSection('special-offers-section'); setMobileMenuOpen(false); }}
              className="text-left px-3 py-2.5 rounded-xl text-rose-700 font-semibold flex items-center gap-2 hover:bg-rose-50/60 active:bg-rose-100/60 tap-bounce"
            >
              <span className="w-2 h-2 rounded-full bg-rose-600"></span>
              <span>Offerte Speciali</span>
            </button>
            <button 
              onClick={() => { onNavigateSection('new-arrivals-section'); setMobileMenuOpen(false); }}
              className="text-left px-3 py-2.5 rounded-xl text-emerald-800 font-semibold flex items-center gap-2 hover:bg-emerald-50/60 active:bg-emerald-100/60 tap-bounce"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
              <span>Nuovi Arrivi</span>
            </button>
            <button 
              onClick={() => { onNavigateSection('products-section'); setMobileMenuOpen(false); }}
              className="text-left px-3 py-2.5 rounded-xl text-slate-800 hover:bg-stone-100 active:bg-stone-200 tap-bounce"
            >
              Alimentari Africani &amp; Caraibici
            </button>
            <button 
              onClick={() => { onNavigateSection('categories-section'); setMobileMenuOpen(false); }}
              className="text-left px-3 py-2.5 rounded-xl text-slate-800 hover:bg-stone-100 active:bg-stone-200 tap-bounce"
            >
              Esplora per Categoria
            </button>
            <button 
              onClick={() => { onNavigateSection('recipes-section'); setMobileMenuOpen(false); }}
              className="text-left px-3 py-2.5 rounded-xl text-slate-800 hover:bg-stone-100 active:bg-stone-200 tap-bounce"
            >
              Ricette Tradizionali
            </button>
            <button 
              onClick={() => { onOpenBiometrics(); setMobileMenuOpen(false); }}
              className="text-left px-3 py-2.5 rounded-xl text-[#124b2e] font-semibold flex items-center gap-2 hover:bg-emerald-50 active:bg-emerald-100 tap-bounce"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
              <span>Sportello NIN &amp; BVN Messina</span>
            </button>
            <button 
              onClick={() => { onNavigateSection('location-section'); setMobileMenuOpen(false); }}
              className="text-left px-3 py-2.5 rounded-xl text-slate-800 hover:bg-stone-100 active:bg-stone-200 tap-bounce"
            >
              Dove Siamo a Messina (Via Ugo Bassi 104)
            </button>
            <button 
              onClick={() => { onNavigateSection('reviews-section'); setMobileMenuOpen(false); }}
              className="text-left px-3 py-2.5 rounded-xl text-slate-800 hover:bg-stone-100 active:bg-stone-200 tap-bounce"
            >
              Recensioni dei Clienti
            </button>
            {onOpenCustomerPortal && (
              <button
                onClick={() => { onOpenCustomerPortal('orders'); setMobileMenuOpen(false); }}
                className="text-left px-3 py-2.5 rounded-xl text-[#124b2e] font-bold flex items-center justify-between gap-2 bg-emerald-50/60 hover:bg-emerald-100/60 tap-bounce"
              >
                <span className="flex items-center gap-2">
                  <User className="w-4 h-4" />
                  <span>{customer ? `Area Cliente (${customer.displayName || customer.phone})` : 'Area Cliente · Accedi / Ordini'}</span>
                </span>
                {customerUnreadCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold tabular-nums">
                    {customerUnreadCount}
                  </span>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </header>
  );
};
