import { useState, useEffect, useCallback, useRef } from 'react';
import { CustomerAccount, CustomerChatMessage, CustomerNotification, Order } from '../types';

// Strictly in-memory session storage (never written to localStorage or sessionStorage)
let inMemoryCustomerToken = '';
let inMemoryCustomerProfile: CustomerAccount | null = null;

function extractErrorMsg(data: any, fallback: string): string {
  if (!data) return fallback;
  if (typeof data === 'string' && data.trim()) return data;
  if (typeof data.error === 'string' && data.error.trim()) return data.error;
  if (typeof data.error?.message === 'string' && data.error.message.trim()) return data.error.message;
  if (typeof data.message === 'string' && data.message.trim()) return data.message;
  return fallback;
}

async function safeJson<T = any>(res: Response): Promise<{ ok: boolean; data: T | null }> {
  const txt = await res.text();
  if (!txt) return { ok: true, data: null };
  try {
    return { ok: true, data: JSON.parse(txt) as T };
  } catch {
    return { ok: false, data: null };
  }
}

export function useCustomerSession() {
  const [token, setToken] = useState<string>(() => inMemoryCustomerToken);
  const [customer, setCustomer] = useState<CustomerAccount | null>(() => inMemoryCustomerProfile);
  const [orders, setOrders] = useState<Order[]>([]);
  const [notifications, setNotifications] = useState<CustomerNotification[]>([]);
  const [messages, setMessages] = useState<CustomerChatMessage[]>([]);
  const [hasLoadedMessages, setHasLoadedMessages] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);

  const isAuthenticated = Boolean(token && customer);
  const unreadNotificationsCount = notifications.filter(n => !n.isRead).length;
  const unreadMessagesCount = hasLoadedMessages
    ? messages.filter(m => m.senderRole === 'admin' && !m.readByCustomer).length
    : Number(customer?.unreadMessagesCount || 0);
  const totalUnreadCount = unreadNotificationsCount + unreadMessagesCount;

  const clearSession = useCallback((notice?: string) => {
    inMemoryCustomerToken = '';
    inMemoryCustomerProfile = null;
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    setToken('');
    setCustomer(null);
    setOrders([]);
    setNotifications([]);
    setMessages([]);
    setHasLoadedMessages(false);
    setSseConnected(false);
    if (notice) setStatusNotice(notice);
  }, []);

  const refreshCustomerData = useCallback(async (overrideToken?: string, options?: { silent?: boolean }) => {
    const activeToken = overrideToken || inMemoryCustomerToken;
    if (!activeToken) return;
    if (!options?.silent) setLoadingData(true);

    try {
      const headers = { Authorization: `Bearer ${activeToken}`, Accept: 'application/json' };
      const [meRes, ordersRes, notifsRes] = await Promise.all([
        fetch('/api/customer/me', { headers, cache: 'no-store' }),
        fetch('/api/customer/orders', { headers, cache: 'no-store' }),
        fetch('/api/customer/notifications', { headers, cache: 'no-store' })
      ]);

      if (meRes.status === 401 || meRes.status === 403) {
        const parsedErr = await safeJson(meRes);
        clearSession(extractErrorMsg(parsedErr.data, 'Sessione cliente terminata.'));
        return;
      }

      const [meParsed, ordersParsed, notifsParsed] = await Promise.all([
        safeJson<CustomerAccount>(meRes),
        safeJson<Order[]>(ordersRes),
        safeJson<CustomerNotification[]>(notifsRes)
      ]);

      if (meRes.ok && meParsed.ok && meParsed.data) {
        inMemoryCustomerProfile = meParsed.data;
        setCustomer(meParsed.data);
      }
      if (ordersRes.ok && ordersParsed.ok && Array.isArray(ordersParsed.data)) {
        setOrders(ordersParsed.data);
      }
      if (notifsRes.ok && notifsParsed.ok && Array.isArray(notifsParsed.data)) {
        setNotifications(notifsParsed.data);
      }
    } catch {
      // Keep existing state silently on transient network hiccup
    } finally {
      if (!options?.silent) setLoadingData(false);
    }
  }, [clearSession]);

  const fetchChatMessages = useCallback(async (overrideToken?: string) => {
    const activeToken = overrideToken || inMemoryCustomerToken;
    if (!activeToken) return;
    try {
      const res = await fetch('/api/customer/messages', {
        headers: { Authorization: `Bearer ${activeToken}`, Accept: 'application/json' },
        cache: 'no-store'
      });
      if (res.status === 401 || res.status === 403) {
        clearSession('Sessione terminata o account sospeso.');
        return;
      }
      const parsed = await safeJson<CustomerChatMessage[]>(res);
      if (res.ok && parsed.ok && Array.isArray(parsed.data)) {
        setMessages(parsed.data);
        setHasLoadedMessages(true);
        setCustomer(prev => (prev ? { ...prev, unreadMessagesCount: 0 } : prev));
      }
    } catch {
      // Non-fatal
    }
  }, [clearSession]);

  const setAuthenticatedSession = useCallback(async (newToken: string, profile: CustomerAccount) => {
    inMemoryCustomerToken = newToken;
    inMemoryCustomerProfile = profile;
    setToken(newToken);
    setCustomer(profile);
    setHasLoadedMessages(false);
    setStatusNotice(null);
    await refreshCustomerData(newToken);
  }, [refreshCustomerData]);

  const logout = useCallback(async () => {
    const activeToken = inMemoryCustomerToken;
    clearSession();
    if (activeToken) {
      try {
        await fetch('/api/customer/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${activeToken}` }
        });
      } catch {
        // Ignore network errors on logout
      }
    }
  }, [clearSession]);

  const markNotificationRead = useCallback(async (id: string) => {
    const activeToken = inMemoryCustomerToken;
    if (!activeToken) return;
    setNotifications(prev => prev.map(n => (n.id === id ? { ...n, isRead: true } : n)));
    try {
      await fetch(`/api/customer/notifications/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${activeToken}` }
      });
    } catch {
      // Non-fatal
    }
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    const activeToken = inMemoryCustomerToken;
    if (!activeToken) return;
    setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
    try {
      await fetch('/api/customer/notifications/read-all', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${activeToken}` }
      });
    } catch {
      // Non-fatal
    }
  }, []);

  const sendMessage = useCallback(async (body: string): Promise<{ ok: boolean; error?: string }> => {
    const activeToken = inMemoryCustomerToken;
    if (!activeToken) return { ok: false, error: 'Non autenticato.' };
    try {
      const res = await fetch('/api/customer/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${activeToken}`
        },
        body: JSON.stringify({ body })
      });
      const parsed = await safeJson<{ message?: CustomerChatMessage; error?: string }>(res);
      if (!res.ok) {
        return { ok: false, error: extractErrorMsg(parsed.data, 'Impossibile inviare il messaggio.') };
      }
      if (parsed.data?.message) {
        setMessages(prev =>
          prev.some(m => m.id === parsed.data!.message!.id) ? prev : [...prev, parsed.data!.message!]
        );
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Errore di rete durante l’invio.' };
    }
  }, []);

  const updateDisplayName = useCallback(async (displayName: string): Promise<{ ok: boolean; error?: string }> => {
    const activeToken = inMemoryCustomerToken;
    if (!activeToken) return { ok: false, error: 'Non autenticato.' };
    try {
      const res = await fetch('/api/customer/me', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${activeToken}`
        },
        body: JSON.stringify({ displayName })
      });
      const parsed = await safeJson<{ customer?: CustomerAccount; error?: string }>(res);
      if (!res.ok || !parsed.data?.customer) {
        return { ok: false, error: extractErrorMsg(parsed.data, 'Aggiornamento profilo non riuscito.') };
      }
      inMemoryCustomerProfile = parsed.data.customer;
      setCustomer(parsed.data.customer);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Errore di connessione.' };
    }
  }, []);

  // Real-time SSE stream + fallback background sync while authenticated
  useEffect(() => {
    if (!token || !customer) {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      setSseConnected(false);
      return;
    }

    let cancelled = false;

    const connectStream = async () => {
      try {
        const res = await fetch('/api/customer/stream-token', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
        });
        const parsed = await safeJson<{ ticket?: string }>(res);
        if (!res.ok || !parsed.data?.ticket || cancelled) return;

        const es = new EventSource(`/api/events/stream?ticket=${encodeURIComponent(parsed.data.ticket)}`);
        eventSourceRef.current = es;

        es.addEventListener('connected', () => {
          if (!cancelled) setSseConnected(true);
        });

        es.addEventListener('notification:created', (evt) => {
          try {
            const notif = JSON.parse((evt as MessageEvent).data) as CustomerNotification;
            setNotifications(prev => (prev.some(n => n.id === notif.id) ? prev : [notif, ...prev]));
          } catch {
            // Ignore malformed event
          }
        });

        es.addEventListener('order:created', (evt) => {
          try {
            const order = JSON.parse((evt as MessageEvent).data) as Order;
            setOrders(prev => (prev.some(o => o.id === order.id) ? prev : [order, ...prev]));
          } catch {
            refreshCustomerData(token, { silent: true });
          }
        });

        es.addEventListener('order:updated', (evt) => {
          try {
            const updatedOrder = JSON.parse((evt as MessageEvent).data) as Order;
            setOrders(prev => {
              const exists = prev.some(o => o.id === updatedOrder.id);
              return exists
                ? prev.map(o => (o.id === updatedOrder.id ? updatedOrder : o))
                : [updatedOrder, ...prev];
            });
          } catch {
            refreshCustomerData(token, { silent: true });
          }
        });

        es.addEventListener('chat:message', (evt) => {
          try {
            const msg = JSON.parse((evt as MessageEvent).data) as CustomerChatMessage;
            setMessages(prev => (prev.some(m => m.id === msg.id) ? prev : [...prev, msg]));
            if (msg.senderRole === 'admin' && !msg.readByCustomer) {
              setCustomer(prev =>
                prev
                  ? { ...prev, unreadMessagesCount: Number(prev.unreadMessagesCount || 0) + 1 }
                  : prev
              );
            }
          } catch {
            // Ignore
          }
        });

        es.addEventListener('account:suspended', () => {
          clearSession('Il tuo account è stato sospeso dall’amministratore.');
        });

        es.addEventListener('account:deleted', () => {
          clearSession('Il tuo account è stato eliminato.');
        });

        es.onerror = () => {
          if (!cancelled) setSseConnected(false);
        };
      } catch {
        if (!cancelled) setSseConnected(false);
      }
    };

    connectStream();

    const pollInterval = window.setInterval(() => {
      if (!document.hidden && inMemoryCustomerToken) {
        refreshCustomerData(inMemoryCustomerToken, { silent: true });
      }
    }, 10000);

    return () => {
      cancelled = true;
      window.clearInterval(pollInterval);
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, [token, customer?.id, clearSession, refreshCustomerData]);

  return {
    token,
    customer,
    isAuthenticated,
    orders,
    notifications,
    messages,
    loadingData,
    sseConnected,
    statusNotice,
    unreadNotificationsCount,
    unreadMessagesCount,
    totalUnreadCount,
    setAuthenticatedSession,
    refreshCustomerData,
    fetchChatMessages,
    logout,
    markNotificationRead,
    markAllNotificationsRead,
    sendMessage,
    updateDisplayName
  };
}
