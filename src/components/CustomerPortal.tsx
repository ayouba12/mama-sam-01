import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  User,
  Phone,
  ShieldCheck,
  ShoppingBag,
  Bell,
  MessageCircle,
  LogOut,
  ArrowLeft,
  Send,
  CheckCircle2,
  Clock,
  PackageCheck,
  AlertCircle,
  Check,
  ChevronRight,
  MapPin,
  Sparkles,
  RefreshCw,
  Menu,
  Store
} from 'lucide-react';
import {
  CustomerAccount,
  CustomerChatMessage,
  CustomerNotification,
  Order,
  StoreSettings
} from '../types';
import { resolveImage } from '../utils/imageHelper';
import { BrandLogo } from './BrandLogo';

export type CustomerPortalTab = 'orders' | 'notifications' | 'messages' | 'profile';

interface CustomerPortalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: CustomerPortalTab;
  settings: StoreSettings;
  isAuthenticated: boolean;
  customer: CustomerAccount | null;
  orders: Order[];
  notifications: CustomerNotification[];
  messages: CustomerChatMessage[];
  loadingData: boolean;
  sseConnected: boolean;
  statusNotice: string | null;
  unreadNotificationsCount: number;
  unreadMessagesCount: number;
  onAuthenticated: (token: string, profile: CustomerAccount) => Promise<void>;
  onRefreshData: () => Promise<void>;
  onFetchChatMessages: () => Promise<void>;
  onLogout: () => Promise<void>;
  onMarkNotificationRead: (id: string) => Promise<void>;
  onMarkAllNotificationsRead: () => Promise<void>;
  onSendMessage: (body: string) => Promise<{ ok: boolean; error?: string }>;
  onUpdateDisplayName: (displayName: string) => Promise<{ ok: boolean; error?: string }>;
  onOpenPushPreferences?: () => void;
}

const ORDER_STATUS_META: Record<
  string,
  { label: string; colorClass: string; step: number }
> = {
  pending: {
    label: 'In attesa di conferma',
    colorClass: 'bg-amber-50 text-amber-800 border-amber-200',
    step: 1
  },
  confirmed: {
    label: 'Confermato',
    colorClass: 'bg-blue-50 text-blue-800 border-blue-200',
    step: 1
  },
  preparing: {
    label: 'In preparazione',
    colorClass: 'bg-amber-50 text-amber-900 border-amber-300',
    step: 2
  },
  ready: {
    label: 'Pronto per il ritiro',
    colorClass: 'bg-emerald-50 text-[#124b2e] border-emerald-300',
    step: 3
  },
  completed: {
    label: 'Completato',
    colorClass: 'bg-stone-100 text-slate-800 border-stone-300',
    step: 4
  },
  collected: {
    label: 'Ritirato',
    colorClass: 'bg-stone-100 text-slate-800 border-stone-300',
    step: 4
  },
  cancelled: {
    label: 'Annullato',
    colorClass: 'bg-rose-50 text-rose-800 border-rose-200',
    step: 0
  }
};

function formatDateTimeIt(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export const CustomerPortal: React.FC<CustomerPortalProps> = ({
  isOpen,
  onClose,
  initialTab = 'orders',
  settings,
  isAuthenticated,
  customer,
  orders,
  notifications,
  messages,
  loadingData,
  sseConnected,
  statusNotice,
  unreadNotificationsCount,
  unreadMessagesCount,
  onAuthenticated,
  onRefreshData,
  onFetchChatMessages,
  onLogout,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onSendMessage,
  onUpdateDisplayName,
  onOpenPushPreferences
}) => {
  const [activeTab, setActiveTab] = useState<CustomerPortalTab>(initialTab);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Auth Flow State (Passwordless Phone + OTP)
  const [authStep, setAuthStep] = useState<'phone' | 'otp'>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [normalizedPhoneLabel, setNormalizedPhoneLabel] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [otpSubmitting, setOtpSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authInfo, setAuthInfo] = useState('');
  const [previewOtpCode, setPreviewOtpCode] = useState<string | null>(null);
  const [isExistingCustomerHint, setIsExistingCustomerHint] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [welcomeBanner, setWelcomeBanner] = useState<string | null>(null);

  // Orders & Detail State
  const [orderFilter, setOrderFilter] = useState<'all' | 'active' | 'past'>('all');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  // Chat State
  const [chatDraft, setChatDraft] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState('');
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  // Profile Edit State
  const [displayNameDraft, setDisplayNameDraft] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setMobileMenuOpen(false);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mobileMenuOpen) {
          setMobileMenuOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, mobileMenuOpen, onClose]);

  useEffect(() => {
    if (customer) {
      setDisplayNameDraft(customer.displayName || '');
    }
  }, [customer?.displayName, customer?.id]);

  // Keep selectedOrder synced when orders update via SSE/polling
  useEffect(() => {
    if (!selectedOrder) return;
    const updated = orders.find(o => o.id === selectedOrder.id);
    if (updated) {
      setSelectedOrder(updated);
    }
  }, [orders, selectedOrder?.id]);

  // Fetch & mark chat messages read when viewing Messages tab
  useEffect(() => {
    if (isOpen && isAuthenticated && activeTab === 'messages') {
      onFetchChatMessages();
    }
  }, [isOpen, isAuthenticated, activeTab, onFetchChatMessages]);

  useEffect(() => {
    if (isOpen && activeTab === 'messages') {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, isOpen, activeTab]);

  // Resend timer countdown
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setInterval(() => {
      setResendCooldown(prev => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendCooldown]);

  if (!isOpen) return null;

  const handleRequestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setAuthError('');
    setAuthInfo('');
    setPreviewOtpCode(null);

    const targetPhone = (authStep === 'otp' && normalizedPhoneLabel ? normalizedPhoneLabel : phoneInput).trim();
    if (!targetPhone) {
      setAuthError('Inserisci il tuo numero di telefono per continuare.');
      return;
    }

    setOtpSubmitting(true);
    try {
      const res = await fetch('/api/customer/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ phone: targetPhone })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Impossibile inviare il codice di verifica.');
      }

      setNormalizedPhoneLabel(data.phone || targetPhone);
      setIsExistingCustomerHint(Boolean(data.isExistingAccount));
      setChallengeToken(typeof data.challengeToken === 'string' ? data.challengeToken : '');
      setAuthStep('otp');
      setOtpInput('');
      setResendCooldown(25);
      if (data.deliveryMode === 'preview' && data.previewCode) {
        setPreviewOtpCode(String(data.previewCode));
        setAuthInfo(`Codice OTP generato per ${data.phone || targetPhone}.`);
      } else {
        setAuthInfo(`Abbiamo inviato un codice SMS a 6 cifre al numero ${data.phone || targetPhone}.`);
      }
    } catch (err: any) {
      setAuthError(err?.message || 'Errore di rete durante la richiesta del codice.');
    } finally {
      setOtpSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const targetPhone = normalizedPhoneLabel || phoneInput.trim();
    const cleanCode = otpInput.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setAuthError('Inserisci tutte le 6 cifre del codice OTP.');
      return;
    }

    setOtpSubmitting(true);
    try {
      const res = await fetch('/api/customer/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ phone: targetPhone, code: cleanCode, challengeToken })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.token || !data?.customer) {
        throw new Error(data?.error || 'Codice OTP non valido o scaduto.');
      }

      await onAuthenticated(data.token, data.customer);
      setAuthStep('phone');
      setOtpInput('');
      setChallengeToken('');
      setPreviewOtpCode(null);
      setAuthInfo('');
      if (data.isNewAccount) {
        setWelcomeBanner('Account attivato con successo! Benvenuto su Mama Sam Mini Market.');
      } else {
        setWelcomeBanner(null);
      }
    } catch (err: any) {
      setAuthError(err?.message || 'Verifica OTP non riuscita.');
    } finally {
      setOtpSubmitting(false);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = chatDraft.trim();
    if (!body || chatSending) return;
    setChatError('');
    setChatSending(true);
    const res = await onSendMessage(body);
    setChatSending(false);
    if (res.ok) {
      setChatDraft('');
    } else {
      setChatError(res.error || 'Impossibile inviare il messaggio.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileFeedback(null);
    setProfileSaving(true);
    const res = await onUpdateDisplayName(displayNameDraft);
    setProfileSaving(false);
    if (res.ok) {
      setProfileFeedback({ ok: true, text: 'Profilo aggiornato con successo.' });
    } else {
      setProfileFeedback({ ok: false, text: res.error || 'Aggiornamento non riuscito.' });
    }
  };

  const handleNotificationClick = async (notif: CustomerNotification) => {
    if (!notif.isRead) {
      await onMarkNotificationRead(notif.id);
    }
    if (notif.orderId) {
      const targetOrder = orders.find(o => o.id === notif.orderId);
      setActiveTab('orders');
      if (targetOrder) {
        setSelectedOrder(targetOrder);
      }
    } else if (notif.type === 'new_message') {
      setActiveTab('messages');
    }
  };

  const filteredOrders = orders.filter(o => {
    if (orderFilter === 'active') {
      return o.status === 'pending' || o.status === 'confirmed' || o.status === 'preparing' || o.status === 'ready';
    }
    if (orderFilter === 'past') {
      return o.status === 'completed' || o.status === 'collected' || o.status === 'cancelled';
    }
    return true;
  });

  const activeTabMeta: Record<CustomerPortalTab, { title: string; subtitle: string }> = {
    orders: { title: 'I Miei Ordini', subtitle: 'Cronologia e stato ritiro' },
    notifications: { title: 'Notifiche', subtitle: 'Aggiornamenti in tempo reale' },
    messages: { title: 'Messaggi Staff', subtitle: 'Chat privata con il negozio' },
    profile: { title: 'Il Mio Profilo', subtitle: 'Dati account e sessione' }
  };

  const selectMobileTab = (tab: CustomerPortalTab) => {
    setActiveTab(tab);
    if (tab !== 'orders') setSelectedOrder(null);
    setMobileMenuOpen(false);
  };

  const totalPortalUnread = unreadNotificationsCount + unreadMessagesCount;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center pt-[max(0.75rem,env(safe-area-inset-top))] sm:items-center sm:p-4 bg-black/60 backdrop-blur-2xs animate-fade-fast"
      role="dialog"
      aria-modal="true"
      aria-label="Area Cliente Mama Sam"
    >
      <div className="bg-[#fbfbf9] w-full h-[92dvh] max-h-[92dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-4xl rounded-t-3xl sm:rounded-2xl shadow-2xl border-t sm:border border-stone-200 flex flex-col overflow-hidden animate-slide-up-mobile">
        {/* Always-Reachable Top Bar */}
        <div className="bg-[#124b2e] text-white shrink-0">
          {/* Mobile sheet drag pill */}
          <div className="sm:hidden pt-2 flex justify-center">
            <span className="w-10 h-1 rounded-full bg-emerald-200/40" aria-hidden="true" />
          </div>

          <div className="px-4 sm:px-6 pt-2.5 pb-3 sm:py-3.5 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandLogo className="w-9 h-9 ring-white/20 shrink-0" />
              <div className="min-w-0">
                <h2 className="font-bold text-sm sm:text-base tracking-tight truncate">
                  {isAuthenticated
                    ? (
                      <>
                        <span className="sm:hidden">{activeTabMeta[activeTab].title}</span>
                        <span className="hidden sm:inline">Area Personale Cliente</span>
                      </>
                    )
                    : 'Accedi o Registrati · Mama Sam'}
                </h2>
                <p className="text-[11px] text-emerald-200 truncate">
                  {isAuthenticated && customer
                    ? `${customer.displayName ? `${customer.displayName} · ` : ''}${customer.phone}`
                    : 'Accesso rapido e sicuro con solo numero di cellulare'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {isAuthenticated && (
                <>
                  <button
                    type="button"
                    onClick={() => onRefreshData()}
                    disabled={loadingData}
                    className="min-w-[40px] h-10 sm:min-w-0 sm:h-auto p-2 rounded-xl sm:rounded-lg bg-white/10 hover:bg-white/20 text-emerald-100 inline-flex items-center justify-center transition-colors cursor-pointer"
                    title="Aggiorna dati"
                    aria-label="Aggiorna dati"
                  >
                    <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onLogout()}
                    className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white items-center gap-1.5 cursor-pointer transition-colors"
                    title="Esci dal tuo account"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Esci</span>
                  </button>
                  {/* Mobile Hamburger Menu Button matching website header */}
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(prev => !prev)}
                    className="sm:hidden relative min-w-[44px] h-10 rounded-xl bg-white/15 hover:bg-white/25 active:scale-[0.96] text-white inline-flex items-center justify-center transition-all cursor-pointer"
                    aria-label={mobileMenuOpen ? 'Chiudi menu area cliente' : 'Apri menu area cliente'}
                    aria-expanded={mobileMenuOpen}
                  >
                    {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                    {totalPortalUnread > 0 && !mobileMenuOpen && (
                      <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-400 ring-2 ring-[#124b2e]" aria-hidden="true" />
                    )}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onClose}
                className="min-w-[44px] h-10 sm:min-w-0 sm:h-auto p-2 rounded-xl sm:rounded-lg bg-white/10 hover:bg-white/20 active:scale-[0.96] text-white inline-flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Chiudi Area Cliente"
                title="Torna al negozio"
              >
                <X className="w-5 h-5 sm:w-4 sm:h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Unauthenticated: Passwordless Phone + OTP Flow */}
        {!isAuthenticated ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-8 pb-[max(1.5rem,env(safe-area-inset-bottom))] flex items-start sm:items-center justify-center">
            <div className="w-full max-w-md bg-white rounded-2xl border border-stone-200 shadow-sm p-6 sm:p-7 space-y-5">
              <div className="text-center space-y-1.5">
                <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 text-[#124b2e] flex items-center justify-center mx-auto mb-2">
                  <Phone className="w-6 h-6" />
                </div>
                <h3 className="font-bold text-lg text-slate-900">
                  {authStep === 'phone' ? 'Accedi con il tuo Numero' : 'Verifica Codice OTP'}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {authStep === 'phone'
                    ? 'Nessuna password o email richiesta. Inserisci il tuo numero di telefono: se sei un nuovo cliente, l’account si attiverà subito dopo la verifica.'
                    : isExistingCustomerHint
                      ? `Inserisci il codice a 6 cifre inviato al numero ${normalizedPhoneLabel} per accedere.`
                      : `Inserisci il codice a 6 cifre inviato a ${normalizedPhoneLabel} per attivare il tuo account.`}
                </p>
              </div>

              {statusNotice && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>{statusNotice}</span>
                </div>
              )}

              {authError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              {authInfo && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#124b2e] shrink-0 mt-0.5" />
                  <span>{authInfo}</span>
                </div>
              )}

              {previewOtpCode && (
                <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-300 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-700">Codice di verifica immediato:</span>
                    <span className="font-mono text-base font-extrabold tracking-widest text-[#124b2e] tabular-nums">
                      {previewOtpCode}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOtpInput(previewOtpCode)}
                    className="w-full py-1.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-[#124b2e] font-bold text-xs cursor-pointer transition-colors"
                  >
                    Compila automaticamente il codice
                  </button>
                </div>
              )}

              {authStep === 'phone' ? (
                <form onSubmit={handleRequestOtp} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Numero di Cellulare *
                    </label>
                    <input
                      type="tel"
                      required
                      autoComplete="tel"
                      placeholder="es. +39 351 000 0000"
                      value={phoneInput}
                      onChange={e => setPhoneInput(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-base sm:text-sm border border-stone-300 rounded-xl focus:border-[#124b2e] outline-hidden bg-white text-slate-900"
                    />
                    <p className="text-[11px] text-slate-500 mt-1.5">
                      Usa lo stesso numero usato per i tuoi ordini per vedere subito la tua cronologia.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={otpSubmitting}
                    className="w-full py-3 bg-[#124b2e] hover:bg-[#0e3b24] disabled:opacity-60 text-white rounded-xl font-bold text-xs sm:text-sm shadow-xs transition-colors cursor-pointer"
                  >
                    {otpSubmitting ? 'Invio codice in corso...' : 'Invia Codice di Verifica (OTP)'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Codice OTP a 6 cifre *
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      required
                      placeholder="000000"
                      value={otpInput}
                      onChange={e => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className="w-full px-3.5 py-3 text-center font-mono text-xl font-extrabold tracking-[0.35em] border border-stone-300 rounded-xl focus:border-[#124b2e] outline-hidden bg-white text-slate-900 tabular-nums"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={otpSubmitting}
                    className="w-full py-3 bg-[#124b2e] hover:bg-[#0e3b24] disabled:opacity-60 text-white rounded-xl font-bold text-xs sm:text-sm shadow-xs transition-colors cursor-pointer"
                  >
                    {otpSubmitting ? 'Verifica in corso...' : 'Verifica e Accedi'}
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthStep('phone');
                        setOtpInput('');
                        setPreviewOtpCode(null);
                        setAuthError('');
                        setAuthInfo('');
                      }}
                      className="text-slate-600 hover:text-slate-900 font-semibold cursor-pointer"
                    >
                      ← Cambia numero
                    </button>

                    <button
                      type="button"
                      disabled={resendCooldown > 0 || otpSubmitting}
                      onClick={() => handleRequestOtp()}
                      className="text-[#124b2e] hover:underline font-bold disabled:text-slate-400 disabled:no-underline cursor-pointer"
                    >
                      {resendCooldown > 0 ? `Rinvia tra ${resendCooldown}s` : 'Invia nuovo codice'}
                    </button>
                  </div>
                </form>
              )}

              <div className="pt-3 border-t border-stone-100 flex items-center justify-center gap-2 text-[11px] text-slate-500">
                <ShieldCheck className="w-3.5 h-3.5 text-[#124b2e]" />
                <span>Accesso privato cifrato · Solo il tuo numero</span>
              </div>
            </div>
          </div>
        ) : (
          /* Authenticated Customer Dashboard */
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
            {/* Desktop & Tablet Navigation Tabs Bar */}
            <div className="hidden sm:flex bg-white border-b border-stone-200 px-6 items-center gap-2 overflow-x-auto shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('orders');
                  setSelectedOrder(null);
                }}
                className={`px-3.5 py-3 text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  activeTab === 'orders'
                    ? 'border-[#124b2e] text-[#124b2e]'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <ShoppingBag className="w-4 h-4" />
                <span>I Miei Ordini ({orders.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('notifications')}
                className={`px-3.5 py-3 text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  activeTab === 'notifications'
                    ? 'border-[#124b2e] text-[#124b2e]'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Bell className="w-4 h-4" />
                <span>Notifiche</span>
                {unreadNotificationsCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-extrabold bg-rose-600 text-white rounded-full tabular-nums">
                    {unreadNotificationsCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('messages')}
                className={`px-3.5 py-3 text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  activeTab === 'messages'
                    ? 'border-[#124b2e] text-[#124b2e]'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <MessageCircle className="w-4 h-4" />
                <span>Messaggi</span>
                {unreadMessagesCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-extrabold bg-[#124b2e] text-white rounded-full tabular-nums">
                    {unreadMessagesCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                className={`px-3.5 py-3 text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  activeTab === 'profile'
                    ? 'border-[#124b2e] text-[#124b2e]'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <User className="w-4 h-4" />
                <span>Profilo</span>
              </button>
            </div>

            {/* Body Content */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4">
              {welcomeBanner && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#124b2e] shrink-0" />
                    <span className="font-semibold">{welcomeBanner}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWelcomeBanner(null)}
                    className="p-1 hover:bg-emerald-100 rounded-lg cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* TAB 1: ORDERS & REAL-TIME TRACKING */}
              {activeTab === 'orders' && (
                <div className="space-y-4">
                  {selectedOrder ? (
                    /* Individual Order Detail View */
                    <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-6 space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-stone-100">
                        <button
                          type="button"
                          onClick={() => setSelectedOrder(null)}
                          className="text-xs font-bold text-[#124b2e] hover:underline flex items-center gap-1.5 cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>Torna a tutti gli ordini</span>
                        </button>
                        <span
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                            (ORDER_STATUS_META[selectedOrder.status] || ORDER_STATUS_META.pending).colorClass
                          }`}
                        >
                          {(ORDER_STATUS_META[selectedOrder.status] || ORDER_STATUS_META.pending).label}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div>
                          <span className="text-[11px] text-slate-500 uppercase font-bold tracking-wider">
                            Numero Ordine
                          </span>
                          <h3 className="font-mono text-xl font-extrabold text-slate-900 tabular-nums">
                            {selectedOrder.orderNumber}
                          </h3>
                        </div>
                        <div className="text-right">
                          <span className="text-[11px] text-slate-500 block">Totale Ordine</span>
                          <span className="text-xl font-extrabold text-[#124b2e] tabular-nums">
                            €{Number(selectedOrder.total || 0).toFixed(2)}
                          </span>
                        </div>
                      </div>

                      {/* Real-time 4-Step Progress Tracker */}
                      {selectedOrder.status !== 'cancelled' && (
                        <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-2.5">
                          <div className="flex items-center justify-between text-[11px] text-slate-600">
                            <span className="font-bold text-slate-800">Stato Ritiro in Negozio</span>
                            {sseConnected && (
                              <span className="text-[#124b2e] font-semibold">Aggiornamento automatico attivo</span>
                            )}
                          </div>
                          <div className="grid grid-cols-4 gap-2 text-center text-[11px]">
                            {[
                              { step: 1, label: 'Confermato' },
                              { step: 2, label: 'In Preparazione' },
                              { step: 3, label: 'Pronto al Banco' },
                              { step: 4, label: 'Ritirato' }
                            ].map(s => {
                              const curStep = (ORDER_STATUS_META[selectedOrder.status] || ORDER_STATUS_META.pending).step;
                              const done = curStep >= s.step;
                              return (
                                <div key={s.step} className="space-y-1.5">
                                  <div
                                    className={`h-2 rounded-full transition-colors ${
                                      done ? 'bg-[#124b2e]' : 'bg-stone-200'
                                    }`}
                                  />
                                  <span className={done ? 'font-bold text-[#124b2e]' : 'text-slate-400'}>
                                    {s.label}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Metadata */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-1">
                          <p className="text-slate-500">Data Ordine</p>
                          <p className="font-bold text-slate-900 tabular-nums">
                            {formatDateTimeIt(selectedOrder.createdAt)}
                          </p>
                          <p className="text-slate-500 pt-1">Orario Stimato Ritiro</p>
                          <p className="font-semibold text-slate-900">{selectedOrder.pickupTimePreference}</p>
                        </div>

                        <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-1">
                          <p className="text-slate-500">Punto di Ritiro &amp; Pagamento</p>
                          <p className="font-bold text-slate-900 flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-[#124b2e] shrink-0" />
                            <span>Via Ugo Bassi 104, Messina</span>
                          </p>
                          <p className="text-slate-600 pt-1">{selectedOrder.paymentMethod}</p>
                        </div>
                      </div>

                      {(selectedOrder.customerNote || selectedOrder.staffNotes) && (
                        <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs space-y-1">
                          {selectedOrder.customerNote && (
                            <p className="text-slate-700">
                              <strong>Le tue note:</strong> {selectedOrder.customerNote}
                            </p>
                          )}
                          {selectedOrder.staffNotes && (
                            <p className="text-[#124b2e]">
                              <strong>Nota dal negozio:</strong> {selectedOrder.staffNotes}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Ordered Items Table */}
                      <div className="border border-stone-200 rounded-xl overflow-hidden">
                        <div className="bg-stone-50 px-3.5 py-2 border-b border-stone-200 text-[11px] font-bold text-slate-600 uppercase">
                          Articoli ({selectedOrder.items.reduce((s, it) => s + Number(it.quantity || 0), 0)})
                        </div>
                        <div className="divide-y divide-stone-100">
                          {selectedOrder.items.map((it, idx) => (
                            <div key={idx} className="p-3 flex items-center justify-between gap-3 text-xs">
                              <div className="flex items-center gap-3 min-w-0">
                                <img
                                  src={resolveImage(it.image)}
                                  alt={it.productName}
                                  className="w-10 h-10 rounded-lg object-cover bg-stone-100 border border-stone-200 shrink-0"
                                />
                                <div className="min-w-0">
                                  <p className="font-bold text-slate-900 truncate">{it.productName}</p>
                                  <p className="text-[11px] text-slate-500">
                                    {it.quantity}x · €{Number(it.unitPrice || 0).toFixed(2)} cad. ({it.packageSize})
                                  </p>
                                </div>
                              </div>
                              <span className="font-bold text-slate-900 tabular-nums shrink-0">
                                €{Number(it.lineTotal || 0).toFixed(2)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setActiveTab('messages')}
                          className="px-4 py-2 bg-[#124b2e] hover:bg-[#0e3b24] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Chiedi informazioni su questo ordine</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Orders List */
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="font-bold text-base text-slate-900">I Tuoi Ordini</h3>
                          <p className="text-xs text-slate-500">
                            Visualizza gli ordini collegati al numero {customer?.phone}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 text-xs">
                          {[
                            { id: 'all', label: 'Tutti' },
                            { id: 'active', label: 'In Corso' },
                            { id: 'past', label: 'Completati' }
                          ].map(f => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setOrderFilter(f.id as any)}
                              className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                                orderFilter === f.id
                                  ? 'bg-[#124b2e] text-white'
                                  : 'bg-white border border-stone-200 text-slate-600 hover:bg-stone-100'
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {filteredOrders.length === 0 ? (
                        <div className="bg-white rounded-2xl border border-stone-200 p-8 text-center space-y-2">
                          <PackageCheck className="w-9 h-9 text-slate-300 mx-auto" />
                          <h4 className="font-bold text-sm text-slate-800">Nessun ordine presente</h4>
                          <p className="text-xs text-slate-500 max-w-sm mx-auto">
                            Quando effettuerai un ordine per il ritiro in negozio con il tuo numero {customer?.phone}, apparirà qui con aggiornamenti in tempo reale.
                          </p>
                          <button
                            type="button"
                            onClick={onClose}
                            className="mt-2 px-4 py-2 bg-[#124b2e] hover:bg-[#0e3b24] text-white rounded-xl text-xs font-bold cursor-pointer"
                          >
                            Sfoglia il Catalogo
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {filteredOrders.map(order => {
                            const meta = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.pending;
                            const totalQty = order.items.reduce((s, it) => s + Number(it.quantity || 0), 0);
                            return (
                              <button
                                key={order.id}
                                type="button"
                                onClick={() => setSelectedOrder(order)}
                                className="w-full text-left bg-white hover:border-[#124b2e] rounded-xl border border-stone-200 p-4 transition-colors cursor-pointer space-y-2.5"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono font-extrabold text-sm text-slate-900 tabular-nums">
                                      {order.orderNumber}
                                    </span>
                                    <span className="text-[11px] text-slate-500 tabular-nums">
                                      · {formatDateTimeIt(order.createdAt)}
                                    </span>
                                  </div>
                                  <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold ${meta.colorClass}`}>
                                    {meta.label}
                                  </span>
                                </div>

                                <div className="flex items-center justify-between gap-3 text-xs text-slate-600">
                                  <span className="truncate">
                                    {totalQty} {totalQty === 1 ? 'articolo' : 'articoli'} · Ritiro: {order.pickupTimePreference}
                                  </span>
                                  <span className="flex items-center gap-1 font-extrabold text-slate-900 tabular-nums shrink-0">
                                    <span>€{Number(order.total || 0).toFixed(2)}</span>
                                    <ChevronRight className="w-4 h-4 text-slate-400" />
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* TAB 2: INTERNAL NOTIFICATIONS */}
              {activeTab === 'notifications' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-base text-slate-900">Notifiche Account</h3>
                      <p className="text-xs text-slate-500">
                        Aggiornamenti automatici sugli ordini, sul ritiro in negozio e sulle risposte dallo staff
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {onOpenPushPreferences && (
                        <button
                          type="button"
                          onClick={onOpenPushPreferences}
                          className="px-3 py-1.5 rounded-lg bg-white border border-stone-200 hover:border-emerald-400 text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          Avvisi Push Browser
                        </button>
                      )}
                      {unreadNotificationsCount > 0 && (
                        <button
                          type="button"
                          onClick={() => onMarkAllNotificationsRead()}
                          className="px-3 py-1.5 rounded-lg bg-[#124b2e] hover:bg-[#0e3b24] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Segna tutte come lette</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {notifications.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-stone-200 p-8 text-center space-y-2">
                      <Bell className="w-9 h-9 text-slate-300 mx-auto" />
                      <h4 className="font-bold text-sm text-slate-800">Nessuna notifica</h4>
                      <p className="text-xs text-slate-500">
                        Riceverai una notifica qui ogni volta che confermiamo o aggiorniamo un tuo ordine o ti inviamo un messaggio.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {notifications.map(notif => (
                        <button
                          key={notif.id}
                          type="button"
                          onClick={() => handleNotificationClick(notif)}
                          className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                            notif.isRead
                              ? 'bg-white border-stone-200 text-slate-700'
                              : 'bg-emerald-50/70 border-emerald-300 text-slate-900'
                          }`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2">
                              {!notif.isRead && (
                                <span className="w-2 h-2 rounded-full bg-[#124b2e] shrink-0" />
                              )}
                              <p className="font-bold text-xs sm:text-sm text-slate-900">{notif.title}</p>
                            </div>
                            <p className="text-xs text-slate-600 leading-relaxed">{notif.body}</p>
                            <p className="text-[11px] text-slate-400 tabular-nums">
                              {formatDateTimeIt(notif.createdAt)}
                            </p>
                          </div>
                          {!notif.isRead && (
                            <span className="text-[11px] font-bold text-[#124b2e] shrink-0">
                              Nuova
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: PRIVATE CUSTOMER <-> ADMIN CHAT */}
              {activeTab === 'messages' && (
                <div className="bg-white rounded-2xl border border-stone-200 flex flex-col h-full min-h-[340px] sm:h-[56vh] overflow-hidden">
                  <div className="px-4 py-3 bg-stone-50 border-b border-stone-200 flex items-center justify-between gap-2 shrink-0">
                    <div>
                      <h3 className="font-bold text-sm text-slate-900">
                        Chat Privata con {settings.storeName}
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Chiedi disponibilità prodotti, orari di ritiro o assistenza sul tuo ordine
                      </p>
                    </div>
                    <span className="text-[11px] font-semibold text-[#124b2e] flex items-center gap-1 shrink-0">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Privata</span>
                    </span>
                  </div>

                  {/* Thread Messages */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#fbfbf9]">
                    {messages.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-2">
                        <MessageCircle className="w-8 h-8 text-slate-300" />
                        <p className="text-xs font-bold text-slate-700">Inizia una conversazione con Mama Sam</p>
                        <p className="text-xs text-slate-500 max-w-xs">
                          Scrivi qui sotto per inviare un messaggio diretto allo staff del negozio a Messina.
                        </p>
                      </div>
                    ) : (
                      messages.map(m => {
                        const isMine = m.senderRole === 'customer';
                        return (
                          <div
                            key={m.id}
                            className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                          >
                            <div
                              className={`max-w-[82%] sm:max-w-[72%] rounded-2xl px-3.5 py-2.5 text-xs space-y-1 ${
                                isMine
                                  ? 'bg-[#124b2e] text-white'
                                  : 'bg-white border border-stone-200 text-slate-800 shadow-2xs'
                              }`}
                            >
                              {!isMine && (
                                <p className="text-[10px] font-bold text-[#124b2e] uppercase tracking-wider">
                                  Mama Sam Negozio
                                </p>
                              )}
                              <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
                              <p
                                className={`text-[10px] text-right tabular-nums ${
                                  isMine ? 'text-emerald-200' : 'text-slate-400'
                                }`}
                              >
                                {formatDateTimeIt(m.createdAt)}
                              </p>
                            </div>
                          </div>
                        );
                      })
                    )}
                    <div ref={chatBottomRef} />
                  </div>

                  {/* Composer */}
                  <form onSubmit={handleSendChat} className="p-3 bg-white border-t border-stone-200 space-y-2 shrink-0">
                    {chatError && (
                      <p className="text-xs text-rose-700 bg-rose-50 px-3 py-1.5 rounded-lg border border-rose-200">
                        {chatError}
                      </p>
                    )}
                    <div className="flex items-end gap-2">
                      <textarea
                        rows={2}
                        maxLength={1500}
                        placeholder="Scrivi un messaggio a Mama Sam..."
                        value={chatDraft}
                        onChange={e => setChatDraft(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handleSendChat(e);
                          }
                        }}
                        className="flex-1 px-3 py-2 text-base sm:text-xs border border-stone-300 rounded-xl focus:border-[#124b2e] outline-hidden resize-none bg-white text-slate-900"
                      />
                      <button
                        type="submit"
                        disabled={chatSending || !chatDraft.trim()}
                        className="px-4 py-2.5 bg-[#124b2e] hover:bg-[#0e3b24] disabled:opacity-50 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{chatSending ? 'Invio...' : 'Invia'}</span>
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* TAB 4: PROFILE & SESSION */}
              {activeTab === 'profile' && customer && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                  <div className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4 text-xs">
                    <h3 className="font-bold text-sm text-slate-900">Dettagli Account Verificato</h3>
                    <div className="space-y-3">
                      <div className="p-3 rounded-xl bg-stone-50 border border-stone-200">
                        <span className="text-[11px] text-slate-500 block">Numero di Telefono Verificato</span>
                        <span className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                          {customer.phone}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="p-3 rounded-xl bg-stone-50 border border-stone-200">
                          <span className="text-[11px] text-slate-500 block">Stato Account</span>
                          <span className="font-bold text-[#124b2e]">Cliente Verificato · Attivo</span>
                        </div>
                        <div className="p-3 rounded-xl bg-stone-50 border border-stone-200">
                          <span className="text-[11px] text-slate-500 block">Ordini Collegati</span>
                          <span className="font-extrabold text-sm text-slate-900 tabular-nums">
                            {orders.length}
                          </span>
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-1">
                        <span className="text-[11px] text-slate-500 block">Registrato il</span>
                        <span className="font-semibold text-slate-800 tabular-nums flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          {formatDateTimeIt(customer.createdAt)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4 text-xs">
                    <h3 className="font-bold text-sm text-slate-900">Nome sul Profilo</h3>
                    <form onSubmit={handleSaveProfile} className="space-y-3">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Nome e Cognome (facoltativo)
                        </label>
                        <input
                          type="text"
                          maxLength={80}
                          placeholder="es. Mario Rossi o Blessing Adeleke"
                          value={displayNameDraft}
                          onChange={e => setDisplayNameDraft(e.target.value)}
                          className="w-full px-3 py-2 text-base sm:text-xs border border-stone-300 rounded-xl focus:border-[#124b2e] outline-hidden"
                        />
                        <p className="text-[11px] text-slate-500 mt-1">
                          Verrà usato per precompilare i tuoi ordini di ritiro in negozio.
                        </p>
                      </div>

                      {profileFeedback && (
                        <div
                          className={`p-2.5 rounded-lg border text-xs ${
                            profileFeedback.ok
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                              : 'bg-rose-50 border-rose-200 text-rose-800'
                          }`}
                        >
                          {profileFeedback.text}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={profileSaving}
                        className="w-full py-2.5 bg-[#124b2e] hover:bg-[#0e3b24] disabled:opacity-60 text-white rounded-xl font-bold cursor-pointer"
                      >
                        {profileSaving ? 'Salvataggio...' : 'Salva Nome Profilo'}
                      </button>
                    </form>

                    <div className="pt-3 border-t border-stone-100">
                      <button
                        type="button"
                        onClick={() => onLogout()}
                        className="w-full py-2.5 bg-stone-100 hover:bg-stone-200 text-slate-800 rounded-xl font-bold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Disconnetti Sessione</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Mobile Bottom Navigation Bar (Thumb-Friendly, Matches Website Touch UI) */}
            <nav
              className="sm:hidden bg-white border-t border-stone-200 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] grid grid-cols-4 gap-1 shrink-0"
              aria-label="Navigazione Area Cliente"
            >
              <button
                type="button"
                onClick={() => selectMobileTab('orders')}
                className={`relative py-2 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  activeTab === 'orders'
                    ? 'bg-emerald-50 text-[#124b2e]'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <ShoppingBag className="w-4 h-4 shrink-0" />
                <span>Ordini</span>
              </button>

              <button
                type="button"
                onClick={() => selectMobileTab('notifications')}
                className={`relative py-2 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  activeTab === 'notifications'
                    ? 'bg-emerald-50 text-[#124b2e]'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Bell className="w-4 h-4 shrink-0" />
                <span>Avvisi</span>
                {unreadNotificationsCount > 0 && (
                  <span className="absolute top-1 right-3 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[9px] font-extrabold flex items-center justify-center tabular-nums">
                    {unreadNotificationsCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => selectMobileTab('messages')}
                className={`relative py-2 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  activeTab === 'messages'
                    ? 'bg-emerald-50 text-[#124b2e]'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>Chat</span>
                {unreadMessagesCount > 0 && (
                  <span className="absolute top-1 right-3 min-w-[16px] h-4 px-1 rounded-full bg-[#124b2e] text-white text-[9px] font-extrabold flex items-center justify-center tabular-nums">
                    {unreadMessagesCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => selectMobileTab('profile')}
                className={`relative py-2 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  activeTab === 'profile'
                    ? 'bg-emerald-50 text-[#124b2e]'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <User className="w-4 h-4 shrink-0" />
                <span>Profilo</span>
              </button>
            </nav>

            {/* Mobile Hamburger Slide-Up Sheet (Mirrors Main Website Hamburger Menu Design) */}
            {mobileMenuOpen && (
              <div
                className="fixed inset-0 z-[60] sm:hidden flex flex-col justify-end"
                role="dialog"
                aria-modal="true"
                aria-label="Menu Area Cliente Mama Sam"
              >
                <div
                  onClick={() => setMobileMenuOpen(false)}
                  className="fixed inset-0 bg-stone-950/55 backdrop-blur-xs transition-opacity"
                  aria-hidden="true"
                />

                <div className="relative z-10 w-full bg-[#fbfbf9] rounded-t-3xl shadow-2xl border-t border-stone-200 max-h-[85dvh] flex flex-col animate-slide-up-mobile overflow-hidden">
                  {/* Drag affordance */}
                  <div className="pt-2.5 pb-1 flex justify-center shrink-0">
                    <span className="w-10 h-1 rounded-full bg-stone-300" aria-hidden="true" />
                  </div>

                  {/* Sheet Header */}
                  <div className="px-4 py-3 border-b border-stone-200/80 bg-white flex items-center justify-between gap-3 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <BrandLogo className="w-10 h-10" />
                      <div className="min-w-0">
                        <p className="font-serif-display font-extrabold text-base text-[#124b2e] leading-tight truncate">
                          {customer?.displayName || 'Area Cliente'}
                        </p>
                        <p className="text-[11px] font-medium text-slate-500 tabular-nums truncate">
                          {customer?.phone}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMobileMenuOpen(false)}
                      className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl bg-stone-100 hover:bg-stone-200 active:scale-[0.96] text-slate-700 cursor-pointer"
                      aria-label="Chiudi menu area cliente"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Scrollable Sheet Content */}
                  <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4">
                    {/* Verified Status Summary Card */}
                    <div className="p-3.5 rounded-2xl bg-[#124b2e] text-white flex items-center justify-between gap-3 shadow-xs">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-emerald-800/80 flex items-center justify-center shrink-0">
                          <ShieldCheck className="w-5 h-5 text-emerald-200" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate">Account Cliente Verificato</p>
                          <p className="text-[11px] text-emerald-200 truncate">
                            {orders.length} {orders.length === 1 ? 'ordine collegato' : 'ordini collegati'}
                          </p>
                        </div>
                      </div>
                      {sseConnected && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-800 text-emerald-100 text-[10px] font-bold shrink-0">
                          Live
                        </span>
                      )}
                    </div>

                    {/* Portal Sections Grid */}
                    <div>
                      <p className="text-xs font-semibold text-slate-500 px-1 mb-2">
                        Sezioni Area Cliente
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => selectMobileTab('orders')}
                          className={`min-h-[54px] px-3 py-2.5 rounded-xl border font-semibold text-xs flex items-center justify-between gap-2 text-left active:scale-[0.97] transition-transform cursor-pointer ${
                            activeTab === 'orders'
                              ? 'bg-emerald-50 border-emerald-300 text-[#124b2e]'
                              : 'bg-white border-stone-200/90 text-slate-800'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <ShoppingBag className="w-4 h-4 text-[#124b2e] shrink-0" />
                            <span className="truncate">I Miei Ordini</span>
                          </span>
                          <span className="text-[11px] font-bold text-slate-500 tabular-nums shrink-0">
                            {orders.length}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => selectMobileTab('notifications')}
                          className={`min-h-[54px] px-3 py-2.5 rounded-xl border font-semibold text-xs flex items-center justify-between gap-2 text-left active:scale-[0.97] transition-transform cursor-pointer ${
                            activeTab === 'notifications'
                              ? 'bg-emerald-50 border-emerald-300 text-[#124b2e]'
                              : 'bg-white border-stone-200/90 text-slate-800'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <Bell className="w-4 h-4 text-[#124b2e] shrink-0" />
                            <span className="truncate">Notifiche</span>
                          </span>
                          {unreadNotificationsCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold tabular-nums shrink-0">
                              {unreadNotificationsCount}
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => selectMobileTab('messages')}
                          className={`min-h-[54px] px-3 py-2.5 rounded-xl border font-semibold text-xs flex items-center justify-between gap-2 text-left active:scale-[0.97] transition-transform cursor-pointer ${
                            activeTab === 'messages'
                              ? 'bg-emerald-50 border-emerald-300 text-[#124b2e]'
                              : 'bg-white border-stone-200/90 text-slate-800'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <MessageCircle className="w-4 h-4 text-[#124b2e] shrink-0" />
                            <span className="truncate">Messaggi</span>
                          </span>
                          {unreadMessagesCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#124b2e] text-white text-[10px] font-extrabold tabular-nums shrink-0">
                              {unreadMessagesCount}
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => selectMobileTab('profile')}
                          className={`min-h-[54px] px-3 py-2.5 rounded-xl border font-semibold text-xs flex items-center gap-2 text-left active:scale-[0.97] transition-transform cursor-pointer ${
                            activeTab === 'profile'
                              ? 'bg-emerald-50 border-emerald-300 text-[#124b2e]'
                              : 'bg-white border-stone-200/90 text-slate-800'
                          }`}
                        >
                          <User className="w-4 h-4 text-[#124b2e] shrink-0" />
                          <span className="truncate">Il Mio Profilo</span>
                        </button>
                      </div>
                    </div>

                    {/* Quick Actions */}
                    <div>
                      <p className="text-xs font-semibold text-slate-500 px-1 mb-2">
                        Azioni Rapide
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMenuOpen(false);
                            onRefreshData();
                          }}
                          className="min-h-[50px] px-3 py-2.5 rounded-xl bg-white border border-stone-200 text-slate-700 font-semibold text-xs flex items-center gap-2 text-left active:scale-[0.97] transition-transform cursor-pointer"
                        >
                          <RefreshCw className={`w-4 h-4 text-[#124b2e] shrink-0 ${loadingData ? 'animate-spin' : ''}`} />
                          <span>Aggiorna Dati</span>
                        </button>

                        {onOpenPushPreferences && (
                          <button
                            type="button"
                            onClick={() => {
                              setMobileMenuOpen(false);
                              onOpenPushPreferences();
                            }}
                            className="min-h-[50px] px-3 py-2.5 rounded-xl bg-white border border-stone-200 text-slate-700 font-semibold text-xs flex items-center gap-2 text-left active:scale-[0.97] transition-transform cursor-pointer"
                          >
                            <Bell className="w-4 h-4 text-[#124b2e] shrink-0" />
                            <span>Avvisi Push</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setMobileMenuOpen(false);
                            onClose();
                          }}
                          className="min-h-[50px] px-3 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[#124b2e] font-semibold text-xs flex items-center gap-2 text-left active:scale-[0.97] transition-transform cursor-pointer"
                        >
                          <Store className="w-4 h-4 shrink-0" />
                          <span>Torna al Negozio</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setMobileMenuOpen(false);
                            onLogout();
                          }}
                          className="min-h-[50px] px-3 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold text-xs flex items-center gap-2 text-left active:scale-[0.97] transition-transform cursor-pointer"
                        >
                          <LogOut className="w-4 h-4 shrink-0" />
                          <span>Esci Account</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
