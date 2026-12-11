import React, { useState, useEffect, useCallback, useMemo, Suspense, lazy } from 'react';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { TrustStrip } from './components/TrustStrip';
import { CategoriesSection } from './components/CategoriesSection';
import { RecipesSection } from './components/RecipesSection';
import { BiometricsBanner } from './components/BiometricsBanner';
import { ProductCatalog } from './components/ProductCatalog';
import { ReviewsSection } from './components/ReviewsSection';
import { StoreLocationSection } from './components/StoreLocationSection';
import { FaqSection } from './components/FaqSection';
import { AssistanceStrip } from './components/AssistanceStrip';
import { Footer } from './components/Footer';
import { CartDrawer } from './components/CartDrawer';
import { ProductDetailModal } from './components/ProductDetailModal';
import { PromotionsSection } from './components/PromotionsSection';
import { OfflineIndicator } from './components/OfflineIndicator';
import { NotificationPreferencesModal } from './components/NotificationPreferencesModal';
import { usePushNotifications } from './hooks/usePushNotifications';
import { usePWAInstall } from './hooks/usePWAInstall';
import { useCustomerSession } from './hooks/useCustomerSession';
import type { CustomerPortalTab } from './components/CustomerPortal';

import { ShoppingBag, ArrowRight } from 'lucide-react';
import { Product, Recipe, Review, StoreSettings, CartItem, Order } from './types';
import { loadStorefrontDataset } from './utils/storefrontData';

// Lazy-load secondary modals & admin dashboard to keep initial bundle lean and fast
const CheckoutModal = lazy(() => import('./components/CheckoutModal').then(m => ({ default: m.CheckoutModal })));
const RecipeModal = lazy(() => import('./components/RecipeModal').then(m => ({ default: m.RecipeModal })));
const BiometricsModal = lazy(() => import('./components/BiometricsModal').then(m => ({ default: m.BiometricsModal })));
const AdminPortal = lazy(() => import('./components/AdminPortal').then(m => ({ default: m.AdminPortal })));
const CustomerPortal = lazy(() => import('./components/CustomerPortal').then(m => ({ default: m.CustomerPortal })));
const AllergenInfoModal = lazy(() => import('./components/AllergenInfoModal').then(m => ({ default: m.AllergenInfoModal })));
const LegalNoticeModal = lazy(() => import('./components/LegalNoticeModal').then(m => ({ default: m.LegalNoticeModal })));

const DEFAULT_SETTINGS: StoreSettings = {
  announcement: 'Ordina online e ritira comodamente in negozio in Via Ugo Bassi 104, Messina (~30 min)',
  announcementActive: true,
  storeName: 'Mama Sam Mini Market Africano & Caraibico',
  address: 'Via Ugo Bassi 104, Isolato 147, 98123 Messina ME, Italia',
  googleMapsUrl: 'https://maps.google.com/?q=Via+Ugo+Bassi+104+Messina+Italy',
  phone1: '+39 351 290 1397',
  phone2: '+39 351 206 2949',
  whatsappNumber: '393512901397',
  email: 'mamasamafrican@gmail.com',
  hoursMonSat: '8:00 - 20:30 (Orario Continuato)',
  hoursSun: '10:00 - 20:00',
  pickupEstimatedMinutes: 30
};

export default function App() {
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);

  // Navigation & Filter states
  const [selectedCategory, setSelectedCategory] = useState<string>('Tutti i Prodotti');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Cart state
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('mamasam_cart');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Modal / Drawer visibility
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [isBiometricsOpen, setIsBiometricsOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [isAllergenInfoOpen, setIsAllergenInfoOpen] = useState(false);
  const [isLegalNoticeOpen, setIsLegalNoticeOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isCustomerPortalOpen, setIsCustomerPortalOpen] = useState(false);
  const [customerPortalTab, setCustomerPortalTab] = useState<CustomerPortalTab>('orders');

  const push = usePushNotifications();
  const pwa = usePWAInstall();
  const customerSession = useCustomerSession();

  const openCustomerPortal = useCallback((tab: CustomerPortalTab = 'orders') => {
    setCustomerPortalTab(tab);
    setIsCustomerPortalOpen(true);
  }, []);

  // Direct access to Admin (#admin) or Customer Account (#account / #area-cliente)
  useEffect(() => {
    const handleUrlRoute = () => {
      const hash = window.location.hash.toLowerCase();
      const params = new URLSearchParams(window.location.search);
      if (hash === '#admin' || hash === '#portal' || params.get('admin') === 'true') {
        setIsAdminOpen(true);
      } else if (hash === '#account' || hash === '#area-cliente' || hash === '#clienti') {
        setCustomerPortalTab('orders');
        setIsCustomerPortalOpen(true);
      }
    };
    handleUrlRoute();
    window.addEventListener('hashchange', handleUrlRoute);
    return () => window.removeEventListener('hashchange', handleUrlRoute);
  }, []);

  // Sync cart to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('mamasam_cart', JSON.stringify(cart));
    } catch (e) {
      console.error(e);
    }
  }, [cart]);

  // Fetch initial storefront data in parallel with automatic Supabase + static fallback
  const loadInitialData = useCallback(async () => {
    try {
      const data = await loadStorefrontDataset();
      if (data.settings) setSettings(data.settings);
      if (data.categories) setCategories(data.categories);
      if (data.recipes) setRecipes(data.recipes);
      if (data.reviews) setReviews(data.reviews);
      if (data.products) setProducts(data.products);
    } catch (err) {
      console.error('Error fetching storefront data:', err);
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  // Stable Cart Handlers
  const handleAddToCart = useCallback((product: Product, quantity: number) => {
    setCart(prev => {
      const existing = prev.find(item => item.product.id === product.id);
      if (existing) {
        return prev.map(item =>
          item.product.id === product.id
            ? { ...item, quantity: item.quantity + quantity }
            : item
        );
      }
      return [...prev, { product, quantity }];
    });
  }, []);

  const handleRemoveFromCart = useCallback((productId: string) => {
    setCart(prev => prev.filter(item => item.product.id !== productId));
  }, []);

  const handleUpdateCartQuantity = useCallback((productId: string, quantity: number) => {
    if (quantity <= 0) {
      handleRemoveFromCart(productId);
      return;
    }
    setCart(prev =>
      prev.map(item =>
        item.product.id === productId ? { ...item, quantity } : item
      )
    );
  }, [handleRemoveFromCart]);

  const handleClearCart = useCallback(() => {
    setCart([]);
  }, []);

  const handleAddBundleToCart = useCallback((recipe: Recipe): number => {
    const legacyFallbacks: Record<string, string[]> = {
      'prod-11': ['prod-real-20', 'prod-real-28'],
      'prod-5': ['prod-real-12', 'prod-real-13', 'prod-real-11'],
      'prod-9': ['prod-real-21', 'prod-real-22'],
      'prod-17': ['prod-real-27', 'prod-real-30'],
      'prod-2': ['prod-real-14', 'prod-real-23'],
      'prod-10': ['prod-real-17'],
      'prod-8': ['prod-real-22', 'prod-real-9'],
      'prod-26': ['prod-real-29', 'prod-real-8'],
      'prod-30': ['prod-real-30', 'prod-real-27'],
      'prod-18': ['prod-real-24', 'prod-real-19'],
      'prod-24': ['prod-real-19', 'prod-real-17']
    };

    const keywordMatchers: Array<[RegExp, string[]]> = [
      [/riso|rice/i, ['prod-real-20', 'prod-real-28', 'prod-real-15']],
      [/yam|pounded|iyan|kokonte/i, ['prod-real-14', 'prod-real-23']],
      [/gari/i, ['prod-real-24']],
      [/fagioli|beans/i, ['prod-real-19']],
      [/pesce|fish|catfish|crayfish/i, ['prod-real-17']],
      [/maggi|star|dado|dadi|seasoning/i, ['prod-real-12', 'prod-real-13', 'prod-real-11']],
      [/pomodoro|tomato|passata|jollof/i, ['prod-real-21', 'prod-real-22', 'prod-real-26']],
      [/spezie|curry|suya|pepper|scotch|pollo/i, ['prod-real-27', 'prod-real-29', 'prod-real-30']],
      [/olio|oil|palma|cocco/i, ['prod-real-9', 'prod-real-22']],
      [/carne|meat|beef|capra/i, ['prod-real-8', 'prod-real-29']]
    ];

    const availableProducts = products.filter(p => p.isAvailable !== false);
    const chosenIdsInBundle = new Set<string>();
    const resolvedProducts: Product[] = [];

    for (const ing of recipe.ingredients) {
      let match = availableProducts.find(p => p.id === ing.productId);

      if (!match) {
        const candidateIds = legacyFallbacks[ing.productId] || [];
        for (const cid of candidateIds) {
          const candidate = availableProducts.find(p => p.id === cid && !chosenIdsInBundle.has(p.id))
            || availableProducts.find(p => p.id === cid);
          if (candidate) {
            match = candidate;
            break;
          }
        }
      }

      if (!match) {
        for (const [pattern, candidateIds] of keywordMatchers) {
          if (pattern.test(ing.name)) {
            for (const cid of candidateIds) {
              const candidate = availableProducts.find(p => p.id === cid && !chosenIdsInBundle.has(p.id))
                || availableProducts.find(p => p.id === cid);
              if (candidate) {
                match = candidate;
                break;
              }
            }
          }
          if (match) break;
        }
      }

      if (match) {
        chosenIdsInBundle.add(match.id);
        resolvedProducts.push(match);
      }
    }

    if (resolvedProducts.length === 0) {
      return 0;
    }

    setCart(prev => {
      const next = [...prev];
      for (const product of resolvedProducts) {
        const idx = next.findIndex(item => item.product.id === product.id);
        if (idx >= 0) {
          next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        } else {
          next.push({ product, quantity: 1 });
        }
      }
      return next;
    });

    return resolvedProducts.length;
  }, [products]);

  const handleNavigateSection = useCallback((sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  }, []);

  const handleSelectCategory = useCallback((categoryName: string) => {
    setSelectedCategory(categoryName);
    const catalogSection = document.getElementById('products-section');
    if (catalogSection) {
      catalogSection.scrollIntoView({ behavior: 'smooth' });
    }
  }, []);

  const handleClearSearch = useCallback(() => {
    setSearchQuery('');
  }, []);

  const handleWhatsAppOrder = useCallback(() => {
    if (cart.length > 0) {
      const itemList = cart
        .map(i => {
          const itemPrice = i.product.price ?? 0;
          const priceDisplay = i.product.price !== null
            ? `€${(itemPrice * i.quantity).toFixed(2)}`
            : (i.product.observedPrice ? `~${i.product.observedPrice}` : 'Prezzo al banco');
          return `• ${i.quantity}x ${i.product.name} (${i.product.packageSize}) - ${priceDisplay}`;
        })
        .join('\n');
      const total = cart.reduce((s, i) => s + (i.product.price ?? 0) * i.quantity, 0).toFixed(2);
      const text = encodeURIComponent(
        `Ciao Mama Sam! Vorrei effettuare questo ordine per il ritiro in negozio:\n\n${itemList}\n\n*Totale Stimato:* €${total}\n*Punto di Ritiro:* Via Ugo Bassi 104, Messina.`
      );
      window.open(`https://wa.me/${settings.whatsappNumber}?text=${text}`, '_blank');
    } else {
      const text = encodeURIComponent(
        'Ciao Mama Sam! Vorrei avere informazioni sui prodotti freschi disponibili per il ritiro in negozio a Messina.'
      );
      window.open(`https://wa.me/${settings.whatsappNumber}?text=${text}`, '_blank');
    }
  }, [cart, settings.whatsappNumber]);

  const totalCartCount = useMemo(
    () => cart.reduce((sum, i) => sum + i.quantity, 0),
    [cart]
  );

  const cartTotal = useMemo(
    () => Number(cart.reduce((sum, i) => sum + (i.product.price ?? 0) * i.quantity, 0).toFixed(2)),
    [cart]
  );

  return (
    <div className="min-h-screen bg-[#fbfbf9] text-slate-900 flex flex-col font-sans">
      <OfflineIndicator isOnline={pwa.isOnline} />

      {/* 1. Header */}
      <Header
        settings={settings}
        cartCount={totalCartCount}
        onOpenCart={() => setIsCartOpen(true)}
        onOpenAdmin={() => setIsAdminOpen(true)}
        onOpenBiometrics={() => setIsBiometricsOpen(true)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onNavigateSection={handleNavigateSection}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
        isPushSubscribed={push.isSubscribed}
        canInstallPWA={pwa.canInstall}
        isIOSPWA={pwa.isIOS}
        onInstallPWA={pwa.promptInstall}
        customer={customerSession.customer}
        customerUnreadCount={customerSession.totalUnreadCount}
        onOpenCustomerPortal={openCustomerPortal}
      />

      <main className="flex-1">
        {/* 2. Hero Section */}
        <Hero
          settings={settings}
          onShopClick={() => handleNavigateSection('products-section')}
          onShopOffersClick={() => handleNavigateSection('special-offers-section')}
          onDiscoverNewClick={() => handleNavigateSection('new-arrivals-section')}
          onWhatsAppClick={handleWhatsAppOrder}
        />

        {/* 3. Trust Strip */}
        <TrustStrip />

        {/* 3.5. Special Offers & New Arrivals */}
        <PromotionsSection
          products={products}
          onAddToCart={handleAddToCart}
          onOpenProductDetail={setSelectedProduct}
          onNavigateSection={handleNavigateSection}
        />

        {/* 4. Shop by Categories */}
        <CategoriesSection
          categories={categories}
          onSelectCategory={handleSelectCategory}
        />

        {/* 5. Traditional Dishes */}
        <RecipesSection
          recipes={recipes}
          onAddBundleToCart={handleAddBundleToCart}
          onViewRecipe={setSelectedRecipe}
        />

        {/* 6. Biometrics Banner */}
        <BiometricsBanner
          onOpenBiometrics={() => setIsBiometricsOpen(true)}
        />

        {/* 7. Product Catalog */}
        <ProductCatalog
          products={products}
          selectedCategory={selectedCategory}
          onSelectCategory={setSelectedCategory}
          onAddToCart={handleAddToCart}
          onOpenProductDetail={setSelectedProduct}
          searchQuery={searchQuery}
          onClearSearch={handleClearSearch}
        />

        {/* 8. Google Verified Reviews */}
        <ReviewsSection reviews={reviews} />

        {/* 9. Store Location */}
        <StoreLocationSection
          settings={settings}
          onOpenNotifications={() => setIsNotificationsOpen(true)}
        />

        {/* 10. FAQ */}
        <FaqSection />

        {/* 11. Assistance Strip */}
        <AssistanceStrip settings={settings} />
      </main>

      {/* 12. Footer */}
      <Footer
        settings={settings}
        onOpenAdmin={() => setIsAdminOpen(true)}
        onSelectCategory={handleSelectCategory}
        onOpenBiometrics={() => setIsBiometricsOpen(true)}
        onWhatsAppOrder={handleWhatsAppOrder}
        onOpenAllergenInfo={() => setIsAllergenInfoOpen(true)}
        onOpenLegalNotice={() => setIsLegalNoticeOpen(true)}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
        onOpenCustomerPortal={openCustomerPortal}
        canInstallPWA={pwa.canInstall}
        isIOSPWA={pwa.isIOS}
        onInstallPWA={pwa.promptInstall}
      />

      {/* Cart Drawer */}
      {isCartOpen && (
        <CartDrawer
          isOpen={isCartOpen}
          onClose={() => setIsCartOpen(false)}
          items={cart}
          onUpdateQuantity={handleUpdateCartQuantity}
          onRemoveItem={handleRemoveFromCart}
          onClearCart={handleClearCart}
          onProceedToCheckout={() => {
            setIsCartOpen(false);
            setIsCheckoutOpen(true);
          }}
        />
      )}

      {/* Product Details Modal */}
      {selectedProduct && (
        <ProductDetailModal
          product={selectedProduct}
          onClose={() => setSelectedProduct(null)}
          onAddToCart={handleAddToCart}
          onOpenAllergenPolicy={() => setIsAllergenInfoOpen(true)}
        />
      )}

      {/* Notification Preferences Modal */}
      {isNotificationsOpen && (
        <NotificationPreferencesModal
          isOpen={isNotificationsOpen}
          onClose={() => setIsNotificationsOpen(false)}
          isSupported={push.isSupported}
          permission={push.permission}
          isSubscribed={push.isSubscribed}
          isLoading={push.isLoading}
          error={push.error}
          topics={push.topics}
          onSubscribe={push.subscribe}
          onUpdateTopics={push.updateTopics}
          onUnsubscribe={push.unsubscribe}
        />
      )}

      {/* Lazy-Loaded Modals */}
      <Suspense fallback={null}>
        {isCheckoutOpen && (
          <CheckoutModal
            isOpen={isCheckoutOpen}
            onClose={() => setIsCheckoutOpen(false)}
            items={cart}
            settings={settings}
            customer={customerSession.customer}
            customerToken={customerSession.token}
            onOpenCustomerPortal={openCustomerPortal}
            onOrderSuccess={(_order: Order) => {
              setCart([]);
              if (customerSession.isAuthenticated) {
                customerSession.refreshCustomerData(undefined, { silent: true });
              }
            }}
          />
        )}

        {isAllergenInfoOpen && (
          <AllergenInfoModal
            isOpen={isAllergenInfoOpen}
            onClose={() => setIsAllergenInfoOpen(false)}
            settings={settings}
          />
        )}

        {isLegalNoticeOpen && (
          <LegalNoticeModal
            isOpen={isLegalNoticeOpen}
            onClose={() => setIsLegalNoticeOpen(false)}
          />
        )}

        {selectedRecipe && (
          <RecipeModal
            recipe={selectedRecipe}
            onClose={() => setSelectedRecipe(null)}
            onAddBundleToCart={handleAddBundleToCart}
          />
        )}

        {isBiometricsOpen && (
          <BiometricsModal
            isOpen={isBiometricsOpen}
            onClose={() => setIsBiometricsOpen(false)}
            settings={settings}
          />
        )}

        {isAdminOpen && (
          <AdminPortal
            isOpen={isAdminOpen}
            onClose={() => {
              setIsAdminOpen(false);
              if (window.location.hash.toLowerCase() === '#admin' || window.location.hash.toLowerCase() === '#portal') {
                history.replaceState(null, '', window.location.pathname + window.location.search);
              }
            }}
            products={products}
            onRefreshProducts={loadInitialData}
            settings={settings}
            onUpdateSettings={setSettings}
          />
        )}

        {isCustomerPortalOpen && (
          <CustomerPortal
            isOpen={isCustomerPortalOpen}
            onClose={() => {
              setIsCustomerPortalOpen(false);
              const h = window.location.hash.toLowerCase();
              if (h === '#account' || h === '#area-cliente' || h === '#clienti') {
                history.replaceState(null, '', window.location.pathname + window.location.search);
              }
            }}
            initialTab={customerPortalTab}
            settings={settings}
            isAuthenticated={customerSession.isAuthenticated}
            customer={customerSession.customer}
            orders={customerSession.orders}
            notifications={customerSession.notifications}
            messages={customerSession.messages}
            loadingData={customerSession.loadingData}
            sseConnected={customerSession.sseConnected}
            statusNotice={customerSession.statusNotice}
            unreadNotificationsCount={customerSession.unreadNotificationsCount}
            unreadMessagesCount={customerSession.unreadMessagesCount}
            onAuthenticated={customerSession.setAuthenticatedSession}
            onRefreshData={() => customerSession.refreshCustomerData()}
            onFetchChatMessages={() => customerSession.fetchChatMessages()}
            onLogout={customerSession.logout}
            onMarkNotificationRead={customerSession.markNotificationRead}
            onMarkAllNotificationsRead={customerSession.markAllNotificationsRead}
            onSendMessage={customerSession.sendMessage}
            onUpdateDisplayName={customerSession.updateDisplayName}
            onOpenPushPreferences={() => setIsNotificationsOpen(true)}
          />
        )}
      </Suspense>

      {/* Sticky Mobile Floating Order Bar */}
      {totalCartCount > 0 && !isCartOpen && !isCheckoutOpen && (
        <aside aria-label="Riepilogo carrello rapido" className="fixed bottom-3 inset-x-3 sm:hidden z-40 animate-slide-up-mobile">
          <button
            onClick={() => setIsCartOpen(true)}
            className="w-full bg-[#124b2e] active:bg-[#0e3b24] text-white p-3 rounded-2xl shadow-xl flex items-center justify-between border border-emerald-500/40 tap-bounce"
            aria-label={`Visualizza carrello con ${totalCartCount} articoli per un totale di ${cartTotal.toFixed(2)} euro`}
          >
            <div className="flex items-center gap-2.5">
              <div className="relative w-9 h-9 rounded-xl bg-emerald-800 flex items-center justify-center text-white shrink-0">
                <ShoppingBag className="w-5 h-5 text-emerald-300" />
                <span className="absolute -top-1 -right-1 bg-amber-400 text-stone-900 font-extrabold text-[10px] w-4 h-4 rounded-full flex items-center justify-center shadow-xs">
                  {totalCartCount}
                </span>
              </div>
              <div className="text-left">
                <p className="text-[10px] font-bold text-emerald-200 uppercase tracking-wider">
                  Ritiro in Negozio (~30 min)
                </p>
                <p className="text-sm font-extrabold text-white leading-none mt-0.5">
                  €{cartTotal.toFixed(2)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 bg-emerald-600/90 active:bg-emerald-700 px-3 py-1.5 rounded-xl text-xs font-bold text-white shadow-xs">
              <span>Vedi Carrello</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </div>
          </button>
        </aside>
      )}

    </div>
  );
}
