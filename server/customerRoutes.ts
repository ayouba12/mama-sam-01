import type { Express, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { EventEmitter } from 'events';

export interface CustomerRecord {
  id: string;
  phone: string; // Normalized E.164
  phoneRaw: string;
  displayName: string;
  role: 'customer';
  status: 'active' | 'suspended';
  tokenVersion: number;
  phoneVerifiedAt: string;
  lastLoginAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface OtpChallengeRecord {
  id: string;
  phone: string;
  salt: string;
  codeHash: string;
  attempts: number;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

export interface CustomerNotificationRecord {
  id: string;
  customerId: string;
  type: 'order_confirmed' | 'order_status' | 'order_ready' | 'new_message' | 'account_update';
  title: string;
  body: string;
  orderId?: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface CustomerMessageRecord {
  id: string;
  customerId: string;
  senderRole: 'customer' | 'admin';
  body: string;
  readByCustomer: boolean;
  readByAdmin: boolean;
  createdAt: string;
}

export interface CustomerRoutesDeps {
  supabaseServer: any;
  isServerSupabaseConfigured: () => boolean;
  hasServerServiceRoleKey?: boolean;
  toFrontendOrder: (row: any, items?: any[]) => any;
  toFrontendCustomer: (row: any) => any;
  toFrontendCustomerNotification: (row: any) => any;
  toFrontendCustomerMessage: (row: any) => any;
  readData: <T>(file: string, fallback: T) => T;
  writeData: <T>(file: string, data: T) => void;
  requireAdminAuth: (req: Request, res: Response, next: NextFunction) => void;
  getSessionSigningSecret: () => string;
  getClientIp: (req: Request) => string;
  IS_SERVERLESS: boolean;
}

export function normalizeCustomerPhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('00')) {
    cleaned = '+' + cleaned.slice(2);
  }
  // Common Italian mobile formats without +39 (e.g. 3512901397 -> +393512901397)
  if (!cleaned.startsWith('+')) {
    if (/^3\d{8,9}$/.test(cleaned)) {
      cleaned = `+39${cleaned}`;
    } else if (/^39\d{9,10}$/.test(cleaned)) {
      cleaned = `+${cleaned}`;
    } else if (/^[1-9]\d{6,14}$/.test(cleaned)) {
      cleaned = `+${cleaned}`;
    }
  }
  if (!/^\+[1-9]\d{6,14}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

// Shared real-time event hub for server-authoritative updates (SSE)
const realtimeHub = new EventEmitter();
realtimeHub.setMaxListeners(200);

interface RealtimePayload {
  target: 'admin' | 'customer';
  customerId?: string;
  event: string;
  data: any;
}

function emitRealtimeEvent(payload: RealtimePayload): void {
  realtimeHub.emit('dispatch', payload);
}

const revokedCustomerTokens = new Set<string>();
const deletedCustomerIds = new Set<string>();
const suspendedCustomerIds = new Set<string>();
const consumedChallengeIds = new Set<string>();
const otpRateMap = new Map<string, { count: number; windowStart: number; lastSentAt: number }>();
const phoneLoginRateMap = new Map<string, { count: number; windowStart: number }>();

function checkOtpRateLimit(key: string, maxRequests: number, enforceCooldown: boolean): string | null {
  const now = Date.now();
  const entry = otpRateMap.get(key);
  if (!entry || now - entry.windowStart > 15 * 60 * 1000) {
    otpRateMap.set(key, { count: 1, windowStart: now, lastSentAt: now });
    return null;
  }
  if (enforceCooldown && now - entry.lastSentAt < 25 * 1000) {
    const waitSec = Math.ceil((25 * 1000 - (now - entry.lastSentAt)) / 1000);
    return `Attendi ${waitSec} secondi prima di richiedere un nuovo codice SMS.`;
  }
  if (entry.count >= maxRequests) {
    return 'Troppi codici richiesti di recente. Riprova tra qualche minuto.';
  }
  entry.count += 1;
  entry.lastSentAt = now;
  return null;
}

function checkPhoneLoginRateLimit(key: string, maxRequests: number): string | null {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  if (phoneLoginRateMap.size > 5000) {
    for (const [k, v] of phoneLoginRateMap.entries()) {
      if (now - v.windowStart > windowMs) phoneLoginRateMap.delete(k);
    }
  }
  const entry = phoneLoginRateMap.get(key);
  if (!entry || now - entry.windowStart > windowMs) {
    phoneLoginRateMap.set(key, { count: 1, windowStart: now });
    return null;
  }
  if (entry.count >= maxRequests) {
    return 'Troppi tentativi di accesso di recente. Riprova tra qualche minuto.';
  }
  entry.count += 1;
  return null;
}

function hashOtpCode(code: string, salt: string): string {
  return crypto.scryptSync(code, salt, 32).toString('hex');
}

function verifyOtpHash(candidate: string, salt: string, expectedHex: string): boolean {
  try {
    const computed = hashOtpCode(candidate, salt);
    const a = Buffer.from(computed, 'hex');
    const b = Buffer.from(expectedHex, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function isTwilioConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
    process.env.TWILIO_AUTH_TOKEN?.trim() &&
    process.env.TWILIO_FROM_NUMBER?.trim()
  );
}

async function sendSmsViaTwilio(toPhone: string, otpCode: string): Promise<void> {
  const sid = process.env.TWILIO_ACCOUNT_SID!.trim();
  const token = process.env.TWILIO_AUTH_TOKEN!.trim();
  const from = process.env.TWILIO_FROM_NUMBER!.trim();
  const body = `Mama Sam Mini Market: il tuo codice di verifica è ${otpCode}. Scade tra 5 minuti. Non condividerlo con nessuno.`;

  const auth = Buffer.from(`${sid}:${token}`).toString('base64');
  const form = new URLSearchParams({ To: toPhone, From: from, Body: body });
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: form.toString()
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`SMS gateway error (${res.status}): ${errText.slice(0, 120)}`);
  }
}

export function createCustomerService(deps: CustomerRoutesDeps) {
  const {
    supabaseServer,
    isServerSupabaseConfigured,
    hasServerServiceRoleKey = false,
    toFrontendOrder,
    toFrontendCustomer,
    toFrontendCustomerNotification,
    toFrontendCustomerMessage,
    readData,
    writeData,
    requireAdminAuth,
    getSessionSigningSecret,
    getClientIp,
    IS_SERVERLESS
  } = deps;

  function mergeCustomersList(sbList: CustomerRecord[], localList: CustomerRecord[]): CustomerRecord[] {
    const byKey = new Map<string, CustomerRecord>();
    const phoneToKey = new Map<string, string>();

    const addOrMerge = (rec: CustomerRecord) => {
      if (!rec || !rec.id || deletedCustomerIds.has(rec.id)) return;
      const normPhone = normalizeCustomerPhone(rec.phone) || rec.phone;
      const existingKeyByPhone = normPhone ? phoneToKey.get(normPhone) : undefined;
      const existingKey = byKey.has(rec.id) ? rec.id : existingKeyByPhone;

      if (!existingKey) {
        const normalizedRec: CustomerRecord = {
          ...rec,
          phone: normPhone || rec.phone,
          role: 'customer'
        };
        byKey.set(rec.id, normalizedRec);
        if (normPhone) phoneToKey.set(normPhone, rec.id);
        return;
      }

      const prev = byKey.get(existingKey)!;
      const prevTime = new Date(prev.updatedAt || prev.createdAt || 0).getTime();
      const recTime = new Date(rec.updatedAt || rec.createdAt || 0).getTime();
      const newer = recTime > prevTime ? rec : prev;
      const older = recTime > prevTime ? prev : rec;
      byKey.set(existingKey, {
        ...older,
        ...newer,
        id: prev.id,
        displayName: newer.displayName || older.displayName || '',
        role: 'customer'
      });
    };

    for (const c of sbList) addOrMerge(c);
    for (const c of localList) addOrMerge(c);

    return Array.from(byKey.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  function mergeOrdersList(sbOrders: any[], localOrders: any[]): any[] {
    const byId = new Map<string, any>();

    for (const o of sbOrders) {
      if (o?.id) byId.set(o.id, o);
    }

    for (const localOrd of localOrders) {
      if (!localOrd?.id) continue;
      const sbOrd = byId.get(localOrd.id);
      if (!sbOrd) {
        byId.set(localOrd.id, localOrd);
      } else {
        const sbUpdated = new Date(sbOrd.statusUpdatedAt || sbOrd.createdAt || 0).getTime();
        const localUpdated = new Date(localOrd.statusUpdatedAt || localOrd.createdAt || 0).getTime();
        const preferLocalStatus = localUpdated > sbUpdated;
        byId.set(localOrd.id, {
          ...localOrd,
          ...sbOrd,
          status: preferLocalStatus ? localOrd.status : sbOrd.status,
          statusUpdatedAt: preferLocalStatus ? localOrd.statusUpdatedAt : sbOrd.statusUpdatedAt,
          staffNotes: preferLocalStatus ? (localOrd.staffNotes ?? sbOrd.staffNotes) : (sbOrd.staffNotes ?? localOrd.staffNotes),
          customerId: sbOrd.customerId || localOrd.customerId || null,
          customerPhoneNormalized: sbOrd.customerPhoneNormalized || localOrd.customerPhoneNormalized || normalizeCustomerPhone(sbOrd.customerPhone || localOrd.customerPhone) || '',
          items: Array.isArray(sbOrd.items) && sbOrd.items.length > 0
            ? sbOrd.items
            : (Array.isArray(localOrd.items) ? localOrd.items : [])
        });
      }
    }

    return Array.from(byId.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  // ----------------- DATA LOAD / SAVE WITH SUPABASE DUAL-SYNC -----------------
  async function loadAllCustomers(): Promise<CustomerRecord[]> {
    const localList = readData<CustomerRecord[]>('customers.json', []).filter(
      c => c && !deletedCustomerIds.has(c.id)
    );
    let sbList: CustomerRecord[] = [];
    let sbQueryable = false;

    if (isServerSupabaseConfigured() && supabaseServer) {
      try {
        const { data, error } = await supabaseServer
          .from('customers')
          .select('*')
          .order('created_at', { ascending: false });
        if (!error && Array.isArray(data)) {
          sbList = data.map(toFrontendCustomer);
          sbQueryable = hasServerServiceRoleKey;
        } else if (error) {
          console.warn('[Supabase customers] loadAllCustomers error:', error.message);
        }
      } catch (err: any) {
        console.warn('[Supabase customers] loadAllCustomers exception:', err?.message || err);
      }
    }

    const merged = mergeCustomersList(sbList, localList);

    // Opportunistically backfill any local-only customers into Supabase when service role is active
    if (sbQueryable && supabaseServer && localList.length > 0) {
      const sbPhones = new Set(sbList.map(c => normalizeCustomerPhone(c.phone) || c.phone));
      const sbIds = new Set(sbList.map(c => c.id));
      const missingInSb = localList.filter(c => {
        const norm = normalizeCustomerPhone(c.phone) || c.phone;
        return !sbIds.has(c.id) && !sbPhones.has(norm) && !deletedCustomerIds.has(c.id);
      });
      if (missingInSb.length > 0) {
        try {
          const { error: backfillErr } = await supabaseServer.from('customers').upsert(
            missingInSb.map(c => ({
              id: c.id,
              phone: c.phone,
              phone_raw: c.phoneRaw,
              display_name: c.displayName || '',
              role: 'customer',
              status: c.status === 'suspended' ? 'suspended' : 'active',
              token_version: Number(c.tokenVersion || 1),
              phone_verified_at: c.phoneVerifiedAt,
              last_login_at: c.lastLoginAt || null,
              created_at: c.createdAt,
              updated_at: c.updatedAt
            })),
            { onConflict: 'id' }
          );
          if (backfillErr) {
            console.warn('[Supabase customers] backfill error:', backfillErr.message);
          }
        } catch {
          // Non-fatal
        }
      }
    }

    return merged;
  }

  async function findCustomerByIdDetailed(
    customerId: string
  ): Promise<{ customer: CustomerRecord | null; supabaseTableReady: boolean }> {
    if (!customerId || !customerId.startsWith('cus-')) {
      return { customer: null, supabaseTableReady: false };
    }
    let supabaseTableReady = false;
    if (isServerSupabaseConfigured() && supabaseServer) {
      try {
        const { data, error } = await supabaseServer
          .from('customers')
          .select('*')
          .eq('id', customerId)
          .maybeSingle();
        if (!error) {
          // Only trust empty SELECT as "table confirmed & row deleted" when using service_role (RLS bypassed).
          // With anon key, customers RLS returns { data: null, error: null } for every row!
          if (hasServerServiceRoleKey) {
            supabaseTableReady = true;
          }
          if (data) {
            return { customer: toFrontendCustomer(data), supabaseTableReady: true };
          }
        } else {
          console.warn('[Supabase customers] findCustomerById error:', error.message);
        }
      } catch {
        // Table not ready or unreachable -> fallback to local JSON
      }
    }
    const list = readData<CustomerRecord[]>('customers.json', []);
    return {
      customer: list.find(c => c.id === customerId) || null,
      supabaseTableReady
    };
  }

  async function findCustomerById(customerId: string): Promise<CustomerRecord | null> {
    const res = await findCustomerByIdDetailed(customerId);
    return res.customer;
  }

  async function findCustomerByPhone(normalizedPhone: string): Promise<CustomerRecord | null> {
    if (!normalizedPhone) return null;
    if (isServerSupabaseConfigured() && supabaseServer) {
      try {
        const { data, error } = await supabaseServer
          .from('customers')
          .select('*')
          .eq('phone', normalizedPhone)
          .maybeSingle();
        if (!error && data) {
          return toFrontendCustomer(data);
        }
        if (error) {
          console.warn('[Supabase customers] findCustomerByPhone error:', error.message);
        }
      } catch {
        // Fallback
      }
    }
    const list = readData<CustomerRecord[]>('customers.json', []);
    return list.find(c => (normalizeCustomerPhone(c.phone) || c.phone) === normalizedPhone) || null;
  }

  async function saveCustomerRecord(customer: CustomerRecord): Promise<void> {
    const list = readData<CustomerRecord[]>('customers.json', []);
    const idx = list.findIndex(c => c.id === customer.id || c.phone === customer.phone);
    if (idx >= 0) {
      list[idx] = customer;
    } else {
      list.unshift(customer);
    }
    writeData('customers.json', list);

    if (isServerSupabaseConfigured() && supabaseServer) {
      const dbRow = {
        id: customer.id,
        phone: customer.phone,
        phone_raw: customer.phoneRaw,
        display_name: customer.displayName || '',
        role: 'customer',
        status: customer.status,
        token_version: customer.tokenVersion,
        phone_verified_at: customer.phoneVerifiedAt,
        last_login_at: customer.lastLoginAt,
        created_at: customer.createdAt,
        updated_at: customer.updatedAt
      };
      try {
        const { error } = await supabaseServer.from('customers').upsert(dbRow, { onConflict: 'id' });
        if (error) {
          // If unique conflict on phone under another id, reconcile by updating the existing phone row
          if (error.code === '23505' || error.message?.toLowerCase().includes('phone')) {
            const { data: existingByPhone } = await supabaseServer
              .from('customers')
              .select('id')
              .eq('phone', customer.phone)
              .maybeSingle();
            if (existingByPhone?.id) {
              const { error: updateErr } = await supabaseServer
                .from('customers')
                .update({
                  phone_raw: customer.phoneRaw,
                  display_name: customer.displayName || '',
                  status: customer.status,
                  token_version: customer.tokenVersion,
                  phone_verified_at: customer.phoneVerifiedAt,
                  last_login_at: customer.lastLoginAt,
                  updated_at: customer.updatedAt
                })
                .eq('id', existingByPhone.id);
              if (updateErr) {
                console.warn('[Supabase customers] update existing phone error:', updateErr.message);
              }
            }
          } else {
            console.warn('[Supabase customers] upsert error:', error.message);
          }
        }
      } catch (err: any) {
        console.warn('[Supabase customers] upsert exception:', err?.message || err);
      }
    }
  }

  async function loadOrdersMerged(): Promise<any[]> {
    const localOrders = readData<any[]>('orders.json', []);
    let sbOrders: any[] = [];
    if (isServerSupabaseConfigured() && supabaseServer) {
      try {
        let { data, error } = await supabaseServer
          .from('orders')
          .select('*, order_items(*)')
          .order('created_at', { ascending: false });
        if (error) {
          // Fallback query without order_items relation in case order_items FK/table isn't ready
          const plainRes = await supabaseServer
            .from('orders')
            .select('*')
            .order('created_at', { ascending: false });
          if (!plainRes.error && Array.isArray(plainRes.data)) {
            data = plainRes.data;
            error = null;
          }
        }
        if (!error && Array.isArray(data)) {
          sbOrders = data.map((o: any) => toFrontendOrder(o, o.order_items || []));
        } else if (error) {
          console.warn('[Supabase orders] loadOrdersMerged error:', error.message);
        }
      } catch (err: any) {
        console.warn('[Supabase orders] loadOrdersMerged exception:', err?.message || err);
      }
    }
    return mergeOrdersList(sbOrders, localOrders);
  }

  async function loadNotificationsForCustomer(customerId: string): Promise<CustomerNotificationRecord[]> {
    const localNotifs = readData<CustomerNotificationRecord[]>('customer_notifications.json', []).filter(
      n => n.customerId === customerId
    );
    let sbNotifs: CustomerNotificationRecord[] = [];
    if (isServerSupabaseConfigured() && supabaseServer) {
      try {
        const { data, error } = await supabaseServer
          .from('customer_notifications')
          .select('*')
          .eq('customer_id', customerId)
          .order('created_at', { ascending: false })
          .limit(100);
        if (!error && Array.isArray(data)) {
          sbNotifs = data.map(toFrontendCustomerNotification);
        } else if (error) {
          console.warn('[Supabase notifications] load error:', error.message);
        }
      } catch {
        // Fallback
      }
    }
    const byId = new Map<string, CustomerNotificationRecord>();
    for (const n of sbNotifs) byId.set(n.id, n);
    for (const n of localNotifs) {
      if (!byId.has(n.id)) byId.set(n.id, n);
    }
    return Array.from(byId.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 100);
  }

  async function createNotification(input: {
    customerId: string;
    type: CustomerNotificationRecord['type'];
    title: string;
    body: string;
    orderId?: string | null;
  }): Promise<CustomerNotificationRecord> {
    const notif: CustomerNotificationRecord = {
      id: `notif-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      customerId: input.customerId,
      type: input.type,
      title: input.title.substring(0, 120),
      body: input.body.substring(0, 400),
      orderId: input.orderId || null,
      isRead: false,
      createdAt: new Date().toISOString()
    };

    const all = readData<CustomerNotificationRecord[]>('customer_notifications.json', []);
    all.unshift(notif);
    if (all.length > 2000) all.length = 2000;
    writeData('customer_notifications.json', all);

    if (isServerSupabaseConfigured() && supabaseServer) {
      try {
        const { error } = await supabaseServer.from('customer_notifications').insert({
          id: notif.id,
          customer_id: notif.customerId,
          type: notif.type,
          title: notif.title,
          body: notif.body,
          order_id: notif.orderId || null,
          is_read: false,
          created_at: notif.createdAt
        });
        if (error) {
          console.warn('[Supabase notifications] insert error:', error.message);
        }
      } catch {
        // Non-fatal
      }
    }

    emitRealtimeEvent({
      target: 'customer',
      customerId: notif.customerId,
      event: 'notification:created',
      data: notif
    });

    return notif;
  }

  async function loadAllMessages(): Promise<CustomerMessageRecord[]> {
    const localMsgs = readData<CustomerMessageRecord[]>('customer_messages.json', []);
    let sbMsgs: CustomerMessageRecord[] = [];
    if (isServerSupabaseConfigured() && supabaseServer) {
      try {
        const { data, error } = await supabaseServer
          .from('customer_messages')
          .select('*')
          .order('created_at', { ascending: true });
        if (!error && Array.isArray(data)) {
          sbMsgs = data.map(toFrontendCustomerMessage);
        } else if (error) {
          console.warn('[Supabase messages] loadAll error:', error.message);
        }
      } catch {
        // Fallback
      }
    }
    const byId = new Map<string, CustomerMessageRecord>();
    for (const m of sbMsgs) byId.set(m.id, m);
    for (const m of localMsgs) {
      if (!byId.has(m.id)) byId.set(m.id, m);
    }
    return Array.from(byId.values()).sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }

  async function loadMessagesForCustomer(customerId: string): Promise<CustomerMessageRecord[]> {
    const localMsgs = readData<CustomerMessageRecord[]>('customer_messages.json', []).filter(
      m => m.customerId === customerId
    );
    let sbMsgs: CustomerMessageRecord[] = [];
    if (isServerSupabaseConfigured() && supabaseServer) {
      try {
        const { data, error } = await supabaseServer
          .from('customer_messages')
          .select('*')
          .eq('customer_id', customerId)
          .order('created_at', { ascending: true });
        if (!error && Array.isArray(data)) {
          sbMsgs = data.map(toFrontendCustomerMessage);
        } else if (error) {
          console.warn('[Supabase messages] loadForCustomer error:', error.message);
        }
      } catch {
        // Fallback
      }
    }
    const byId = new Map<string, CustomerMessageRecord>();
    for (const m of sbMsgs) byId.set(m.id, m);
    for (const m of localMsgs) {
      if (!byId.has(m.id)) byId.set(m.id, m);
    }
    return Array.from(byId.values()).sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }

  async function appendMessage(input: {
    customerId: string;
    senderRole: 'customer' | 'admin';
    body: string;
  }): Promise<CustomerMessageRecord> {
    const msg: CustomerMessageRecord = {
      id: `msg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      customerId: input.customerId,
      senderRole: input.senderRole,
      body: input.body.trim().substring(0, 1500),
      readByCustomer: input.senderRole === 'customer',
      readByAdmin: input.senderRole === 'admin',
      createdAt: new Date().toISOString()
    };

    const all = readData<CustomerMessageRecord[]>('customer_messages.json', []);
    all.push(msg);
    if (all.length > 5000) {
      all.splice(0, all.length - 5000);
    }
    writeData('customer_messages.json', all);

    if (isServerSupabaseConfigured() && supabaseServer) {
      try {
        const { error } = await supabaseServer.from('customer_messages').insert({
          id: msg.id,
          customer_id: msg.customerId,
          sender_role: msg.senderRole,
          body: msg.body,
          read_by_customer: msg.readByCustomer,
          read_by_admin: msg.readByAdmin,
          created_at: msg.createdAt
        });
        if (error) {
          console.warn('[Supabase messages] insert error:', error.message);
        }
      } catch {
        // Non-fatal
      }
    }

    return msg;
  }

  // ----------------- CUSTOMER TOKEN SIGNING & AUTH MIDDLEWARE -----------------
  function issueCustomerSessionToken(customer: CustomerRecord): { token: string; expiresAt: number } {
    const now = Date.now();
    const expiresAt = now + 7 * 24 * 60 * 60 * 1000; // 7 days customer session
    const payload = {
      tokenScope: 'customer' as const,
      role: 'customer' as const,
      customerId: customer.id,
      phone: customer.phone,
      displayName: customer.displayName || '',
      phoneVerifiedAt: customer.phoneVerifiedAt,
      createdAt: customer.createdAt,
      iat: now,
      exp: expiresAt,
      v: customer.tokenVersion || 1,
      jti: crypto.randomBytes(8).toString('hex')
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto
      .createHmac('sha256', getSessionSigningSecret())
      .update(payloadB64)
      .digest('hex');
    return { token: `${payloadB64}.${sig}`, expiresAt };
  }

  async function verifyCustomerSessionToken(token: string): Promise<CustomerRecord | null> {
    if (!token || revokedCustomerTokens.has(token)) return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, sigHex] = parts;
    if (!payloadB64 || !sigHex) return null;

    try {
      const expectedSig = crypto
        .createHmac('sha256', getSessionSigningSecret())
        .update(payloadB64)
        .digest('hex');
      const candBuf = Buffer.from(sigHex, 'hex');
      const expBuf = Buffer.from(expectedSig, 'hex');
      if (candBuf.length !== expBuf.length || !crypto.timingSafeEqual(candBuf, expBuf)) {
        return null;
      }

      const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
      // Strict role separation: reject non-customer tokens (including admin tokens)
      if (
        payload?.tokenScope !== 'customer' ||
        payload?.role !== 'customer' ||
        typeof payload?.customerId !== 'string' ||
        !payload.customerId.startsWith('cus-') ||
        typeof payload?.exp !== 'number' ||
        Date.now() > payload.exp
      ) {
        return null;
      }

      if (deletedCustomerIds.has(payload.customerId) || suspendedCustomerIds.has(payload.customerId)) {
        return null;
      }

      const { customer, supabaseTableReady } = await findCustomerByIdDetailed(payload.customerId);
      if (customer) {
        if (customer.role !== 'customer' || customer.status !== 'active') {
          return null;
        }
        if (Number(payload.v || 1) < Number(customer.tokenVersion || 1)) {
          return null;
        }
        return customer;
      }

      // If PostgreSQL customers table IS live and returned zero rows, this account was deleted
      if (supabaseTableReady) {
        return null;
      }

      // In multi-instance serverless without a migrated PostgreSQL table yet, /tmp storage is container-local:
      // rehydrate the verified customer from the cryptographically signed HMAC token payload.
      if (IS_SERVERLESS && typeof payload.phone === 'string' && payload.phone.startsWith('+')) {
        const nowIso = new Date().toISOString();
        const hydrated: CustomerRecord = {
          id: payload.customerId,
          phone: payload.phone,
          phoneRaw: payload.phone,
          displayName: typeof payload.displayName === 'string' ? payload.displayName : '',
          role: 'customer',
          status: 'active',
          tokenVersion: Number(payload.v || 1),
          phoneVerifiedAt: typeof payload.phoneVerifiedAt === 'string' ? payload.phoneVerifiedAt : nowIso,
          lastLoginAt: nowIso,
          createdAt: typeof payload.createdAt === 'string' ? payload.createdAt : nowIso,
          updatedAt: nowIso
        };
        const list = readData<CustomerRecord[]>('customers.json', []);
        if (!list.some(c => c.id === hydrated.id)) {
          list.unshift(hydrated);
          writeData('customers.json', list);
        }
        return hydrated;
      }

      return null;
    } catch {
      return null;
    }
  }

  interface CustomerAuthRequest extends Request {
    customer?: CustomerRecord;
    customerToken?: string;
  }

  async function requireCustomerAuth(req: CustomerAuthRequest, res: Response, next: NextFunction) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Accesso cliente richiesto. Verifica il tuo numero di telefono.' });
    }
    const token = authHeader.substring(7).trim();
    const customer = await verifyCustomerSessionToken(token);
    if (!customer) {
      return res.status(401).json({ error: 'Sessione cliente non valida, scaduta o account sospeso.' });
    }
    req.customer = customer;
    req.customerToken = token;
    next();
  }

  function issueStreamTicket(scopePayload: { scope: 'admin' } | { scope: 'customer'; customerId: string }): string {
    const payload = {
      ...scopePayload,
      purpose: 'sse',
      exp: Date.now() + 60 * 1000,
      jti: crypto.randomBytes(6).toString('hex')
    };
    const b64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.createHmac('sha256', getSessionSigningSecret()).update(b64).digest('hex');
    return `${b64}.${sig}`;
  }

  function verifyStreamTicket(ticket: string): { scope: 'admin' } | { scope: 'customer'; customerId: string } | null {
    const parts = ticket.split('.');
    if (parts.length !== 2) return null;
    const [b64, sigHex] = parts;
    try {
      const expected = crypto.createHmac('sha256', getSessionSigningSecret()).update(b64).digest('hex');
      const a = Buffer.from(sigHex, 'hex');
      const b = Buffer.from(expected, 'hex');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      const payload = JSON.parse(Buffer.from(b64, 'base64url').toString('utf-8'));
      if (payload?.purpose !== 'sse' || typeof payload?.exp !== 'number' || Date.now() > payload.exp) {
        return null;
      }
      if (payload.scope === 'admin') return { scope: 'admin' };
      if (payload.scope === 'customer' && typeof payload.customerId === 'string' && payload.customerId.startsWith('cus-')) {
        return { scope: 'customer', customerId: payload.customerId };
      }
      return null;
    } catch {
      return null;
    }
  }

  function signOtpChallengeToken(challenge: OtpChallengeRecord): string {
    const payload = {
      id: challenge.id,
      phone: challenge.phone,
      salt: challenge.salt,
      codeHash: challenge.codeHash,
      expiresAt: challenge.expiresAt
    };
    const b64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.createHmac('sha256', getSessionSigningSecret()).update(b64).digest('hex');
    return `${b64}.${sig}`;
  }

  function verifyOtpChallengeToken(token: unknown): OtpChallengeRecord | null {
    if (typeof token !== 'string' || !token.includes('.')) return null;
    const [b64, sigHex] = token.split('.');
    if (!b64 || !sigHex) return null;
    try {
      const expected = crypto.createHmac('sha256', getSessionSigningSecret()).update(b64).digest('hex');
      const a = Buffer.from(sigHex, 'hex');
      const b = Buffer.from(expected, 'hex');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      const payload = JSON.parse(Buffer.from(b64, 'base64url').toString('utf-8'));
      if (
        typeof payload?.id !== 'string' ||
        typeof payload?.phone !== 'string' ||
        typeof payload?.salt !== 'string' ||
        typeof payload?.codeHash !== 'string' ||
        typeof payload?.expiresAt !== 'string'
      ) {
        return null;
      }
      if (consumedChallengeIds.has(payload.id)) return null;
      return {
        id: payload.id,
        phone: payload.phone,
        salt: payload.salt,
        codeHash: payload.codeHash,
        attempts: 0,
        expiresAt: payload.expiresAt,
        consumedAt: null,
        createdAt: new Date().toISOString()
      };
    } catch {
      return null;
    }
  }

  // ----------------- ORDER HOOKS -----------------
  async function resolveCheckoutCustomer(req: Request): Promise<{
    authenticatedCustomer: CustomerRecord | null;
    suspendedRejection: boolean;
  }> {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return { authenticatedCustomer: null, suspendedRejection: false };
    }
    const token = authHeader.substring(7).trim();
    const parts = token.split('.');
    if (parts.length === 2) {
      try {
        const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf-8'));
        if (payload?.tokenScope === 'customer' && typeof payload.customerId === 'string') {
          const verified = await verifyCustomerSessionToken(token);
          if (!verified) {
            const rawCust = await findCustomerById(payload.customerId);
            if (rawCust?.status === 'suspended') {
              return { authenticatedCustomer: null, suspendedRejection: true };
            }
          }
          return { authenticatedCustomer: verified, suspendedRejection: false };
        }
      } catch {
        // Ignore malformed optional token
      }
    }
    return { authenticatedCustomer: null, suspendedRejection: false };
  }

  async function linkOrderToCustomerAndNotify(order: any): Promise<void> {
    const normalizedPhone = normalizeCustomerPhone(order.customerPhone) || order.customerPhoneNormalized || '';
    let targetCustomerId: string | null = order.customerId || null;
    let matchedCustomer: CustomerRecord | null = null;

    if (targetCustomerId) {
      matchedCustomer = await findCustomerById(targetCustomerId);
    }
    if (!matchedCustomer && normalizedPhone) {
      matchedCustomer = await findCustomerByPhone(normalizedPhone);
      if (matchedCustomer) {
        targetCustomerId = matchedCustomer.id;
      }
    }

    if (
      matchedCustomer &&
      !matchedCustomer.displayName &&
      typeof order.customerName === 'string' &&
      order.customerName.trim().length >= 2 &&
      order.customerName.trim().toLowerCase() !== 'cliente'
    ) {
      await saveCustomerRecord({
        ...matchedCustomer,
        displayName: order.customerName.trim().substring(0, 80),
        updatedAt: new Date().toISOString()
      });
    }

    if (normalizedPhone && !order.customerPhoneNormalized) {
      order.customerPhoneNormalized = normalizedPhone;
    }

    if (targetCustomerId && targetCustomerId !== order.customerId) {
      order.customerId = targetCustomerId;
      const localOrders = readData<any[]>('orders.json', []);
      const idx = localOrders.findIndex(o => o.id === order.id);
      if (idx >= 0) {
        localOrders[idx].customerId = targetCustomerId;
        localOrders[idx].customerPhoneNormalized = normalizedPhone;
        writeData('orders.json', localOrders);
      }
      if (isServerSupabaseConfigured() && supabaseServer) {
        try {
          const { error } = await supabaseServer
            .from('orders')
            .update({ customer_id: targetCustomerId, customer_phone_normalized: normalizedPhone })
            .eq('id', order.id);
          if (error) {
            console.warn('[Supabase orders] link customer update note:', error.message);
          }
        } catch {
          // Non-fatal
        }
      }
    }

    emitRealtimeEvent({
      target: 'admin',
      event: 'order:created',
      data: order
    });

    if (targetCustomerId) {
      await createNotification({
        customerId: targetCustomerId,
        type: 'order_confirmed',
        title: `Ordine ${order.orderNumber} confermato`,
        body: `Abbiamo ricevuto il tuo ordine da €${Number(order.total || 0).toFixed(2)} (${order.pickupTimePreference}).`,
        orderId: order.id
      });
      emitRealtimeEvent({
        target: 'customer',
        customerId: targetCustomerId,
        event: 'order:created',
        data: order
      });
    }
  }

  async function notifyCustomerOnOrderStatusChange(order: any, newStatus: string): Promise<void> {
    const normalizedPhone = order.customerPhoneNormalized || normalizeCustomerPhone(order.customerPhone) || '';
    let targetCustomerId: string | null = order.customerId || null;
    if (!targetCustomerId && normalizedPhone) {
      const matched = await findCustomerByPhone(normalizedPhone);
      if (matched) targetCustomerId = matched.id;
    }
    if (!targetCustomerId) return;

    const statusCopy: Record<string, { type: CustomerNotificationRecord['type']; title: string; body: string }> = {
      confirmed: {
        type: 'order_status',
        title: `Ordine ${order.orderNumber} confermato`,
        body: 'Il negozio ha confermato il tuo ordine per il ritiro.'
      },
      preparing: {
        type: 'order_status',
        title: `Ordine ${order.orderNumber} in preparazione`,
        body: 'Stiamo preparando i tuoi articoli presso Mama Sam Mini Market.'
      },
      ready: {
        type: 'order_ready',
        title: `Ordine ${order.orderNumber} pronto per il ritiro!`,
        body: 'Puoi passare a ritirare il tuo ordine in Via Ugo Bassi 104, Messina.'
      },
      completed: {
        type: 'order_status',
        title: `Ordine ${order.orderNumber} completato`,
        body: 'Grazie per aver scelto Mama Sam Mini Market!'
      },
      collected: {
        type: 'order_status',
        title: `Ordine ${order.orderNumber} ritirato`,
        body: 'Il tuo ordine risulta ritirato in negozio. Grazie!'
      },
      cancelled: {
        type: 'order_status',
        title: `Ordine ${order.orderNumber} annullato`,
        body: order.staffNotes
          ? `Il tuo ordine è stato annullato: ${order.staffNotes}`
          : 'Il tuo ordine è stato annullato. Scrivici nei messaggi per maggiori informazioni.'
      }
    };

    const meta = statusCopy[newStatus];
    if (meta) {
      await createNotification({
        customerId: targetCustomerId,
        type: meta.type,
        title: meta.title,
        body: meta.body,
        orderId: order.id
      });
    }

    emitRealtimeEvent({
      target: 'customer',
      customerId: targetCustomerId,
      event: 'order:updated',
      data: order
    });
  }

  // ----------------- REGISTER ROUTES -----------------
  function registerRoutes(app: Express): void {
    // Prevent caching of live customer and admin customer/chat endpoints
    app.use(['/api/customer', '/api/admin/customers', '/api/admin/conversations'], (_req: Request, res: Response, next: NextFunction) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      next();
    });

    // 1. Customer OTP Request (Phone Number Only — Passwordless)
    app.post('/api/customer/auth/request-otp', async (req: Request, res: Response) => {
      const clientIp = getClientIp(req);
      const ipLimitErr = checkOtpRateLimit(`ip:${clientIp}`, 12, false);
      if (ipLimitErr) {
        return res.status(429).json({ error: ipLimitErr });
      }

      const rawPhone = req.body?.phone;
      const normalizedPhone = normalizeCustomerPhone(rawPhone);
      if (!normalizedPhone) {
        return res.status(400).json({
          error: 'Inserisci un numero di telefono valido con prefisso (es. +39 351 000 0000).'
        });
      }

      const phoneLimitErr = checkOtpRateLimit(`phone:${normalizedPhone}`, 5, true);
      if (phoneLimitErr) {
        return res.status(429).json({ error: phoneLimitErr });
      }

      // Enforce suspended check before creating/sending login OTP
      const existingCustomer = await findCustomerByPhone(normalizedPhone);
      if (existingCustomer?.status === 'suspended') {
        return res.status(403).json({
          error: 'Questo account cliente è attualmente sospeso. Contatta il negozio Mama Sam per assistenza.'
        });
      }

      const twilioReady = isTwilioConfigured();
      const otpCode = String(crypto.randomInt(100000, 1000000));
      const salt = crypto.randomBytes(16).toString('hex');
      const codeHash = hashOtpCode(otpCode, salt);
      const nowIso = new Date().toISOString();
      const expiresAtIso = new Date(Date.now() + 5 * 60 * 1000).toISOString();

      const challenge: OtpChallengeRecord = {
        id: `otp-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        phone: normalizedPhone,
        salt,
        codeHash,
        attempts: 0,
        expiresAt: expiresAtIso,
        consumedAt: null,
        createdAt: nowIso
      };

      const challengeToken = signOtpChallengeToken(challenge);

      // Invalidate any prior unconsumed challenges for this phone, keep history compact
      const challenges = readData<OtpChallengeRecord[]>('otp_challenges.json', []).filter(
        c => !(c.phone === normalizedPhone && !c.consumedAt)
      );
      challenges.unshift(challenge);
      if (challenges.length > 500) challenges.length = 500;
      writeData('otp_challenges.json', challenges);

      if (isServerSupabaseConfigured() && supabaseServer) {
        try {
          await supabaseServer
            .from('otp_challenges')
            .update({ consumed_at: nowIso })
            .eq('phone', normalizedPhone)
            .is('consumed_at', null);
          await supabaseServer.from('otp_challenges').insert({
            id: challenge.id,
            phone: challenge.phone,
            code_hash: challenge.codeHash,
            salt: challenge.salt,
            attempts: 0,
            expires_at: challenge.expiresAt,
            consumed_at: null,
            created_at: challenge.createdAt
          });
        } catch {
          // Local storage / signed challengeToken remains reliable fallback
        }
      }

      if (twilioReady) {
        try {
          await sendSmsViaTwilio(normalizedPhone, otpCode);
          return res.json({
            success: true,
            phone: normalizedPhone,
            isExistingAccount: Boolean(existingCustomer),
            expiresInSeconds: 300,
            challengeToken,
            deliveryMode: 'sms',
            message: `Codice SMS inviato a ${normalizedPhone}.`
          });
        } catch (smsErr: any) {
          console.error('Twilio SMS error:', smsErr?.message || smsErr);
        }
      }

      // Built-in instant OTP verification (works with zero external SMS variables required)
      return res.json({
        success: true,
        phone: normalizedPhone,
        isExistingAccount: Boolean(existingCustomer),
        expiresInSeconds: 300,
        challengeToken,
        deliveryMode: 'preview',
        previewCode: otpCode,
        message: `Codice di verifica generato per ${normalizedPhone}.`
      });
    });

    async function upsertActiveCustomerByPhone(
      normalizedPhone: string,
      rawPhone: unknown,
      optionalDisplayName?: string
    ): Promise<{ customer?: CustomerRecord; isNewAccount: boolean; suspended?: boolean }> {
      const nowIso = new Date().toISOString();
      const cleanOptionalName =
        typeof optionalDisplayName === 'string' && optionalDisplayName.trim().length >= 2
          ? optionalDisplayName.trim().substring(0, 80)
          : '';

      let customer = await findCustomerByPhone(normalizedPhone);
      if (customer) {
        if (customer.status === 'suspended') {
          return { isNewAccount: false, suspended: true };
        }
        customer = {
          ...customer,
          displayName: customer.displayName || cleanOptionalName || '',
          role: 'customer',
          phoneVerifiedAt: nowIso,
          lastLoginAt: nowIso,
          updatedAt: nowIso
        };
        await saveCustomerRecord(customer);
        return { customer, isNewAccount: false };
      }

      // Infer optional friendly name from prior checkout orders placed with this phone if not supplied
      const existingOrders = await loadOrdersMerged();
      const matchingOrders = existingOrders.filter(
        o => (o.customerPhoneNormalized || normalizeCustomerPhone(o.customerPhone)) === normalizedPhone
      );
      const inferredName = cleanOptionalName || matchingOrders[0]?.customerName || '';

      customer = {
        id: `cus-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        phone: normalizedPhone,
        phoneRaw: typeof rawPhone === 'string' ? rawPhone.trim().substring(0, 30) : normalizedPhone,
        displayName: String(inferredName).trim().substring(0, 80),
        role: 'customer',
        status: 'active',
        tokenVersion: 1,
        phoneVerifiedAt: nowIso,
        lastLoginAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      await saveCustomerRecord(customer);

      // Link any prior guest orders matching this phone number
      if (matchingOrders.length > 0) {
        const localOrders = readData<any[]>('orders.json', []);
        let touchedLocal = false;
        for (const ord of localOrders) {
          const ordNorm = ord.customerPhoneNormalized || normalizeCustomerPhone(ord.customerPhone);
          if (ordNorm === normalizedPhone && !ord.customerId) {
            ord.customerId = customer.id;
            ord.customerPhoneNormalized = normalizedPhone;
            touchedLocal = true;
          }
        }
        if (touchedLocal) writeData('orders.json', localOrders);

        if (isServerSupabaseConfigured() && supabaseServer) {
          try {
            await supabaseServer
              .from('orders')
              .update({ customer_id: customer.id, customer_phone_normalized: normalizedPhone })
              .eq('customer_phone_normalized', normalizedPhone)
              .is('customer_id', null);
          } catch {
            // Non-fatal
          }
        }
      }

      await createNotification({
        customerId: customer.id,
        type: 'account_update',
        title: 'Account attivato con successo',
        body: matchingOrders.length > 0
          ? `Benvenuto su Mama Sam Mini Market! Abbiamo collegato ${matchingOrders.length} ${matchingOrders.length === 1 ? 'ordine precedente' : 'ordini precedenti'} al tuo numero.`
          : 'Benvenuto su Mama Sam Mini Market! Da qui puoi seguire i tuoi ordini e scriverci direttamente.'
      });

      emitRealtimeEvent({
        target: 'admin',
        event: 'customer:registered',
        data: {
          id: customer.id,
          phone: customer.phone,
          displayName: customer.displayName,
          createdAt: customer.createdAt
        }
      });

      return { customer, isNewAccount: true };
    }

    // 1b. Instant Phone-Only Customer Login / Account Creation (No OTP wait)
    app.post('/api/customer/auth/phone-login', async (req: Request, res: Response) => {
      if (
        req.body &&
        ('role' in req.body || 'status' in req.body || 'permissions' in req.body || 'tokenVersion' in req.body)
      ) {
        return res.status(403).json({
          error: 'Operazione non consentita: ruolo e stato sono gestiti esclusivamente dal sistema.'
        });
      }

      const clientIp = getClientIp(req);
      const ipLimitErr = checkPhoneLoginRateLimit(`ip:${clientIp}`, 15);
      if (ipLimitErr) {
        return res.status(429).json({ error: ipLimitErr });
      }

      const rawPhone = req.body?.phone;
      const normalizedPhone = normalizeCustomerPhone(rawPhone);
      if (!normalizedPhone) {
        return res.status(400).json({
          error: 'Inserisci un numero di telefono valido (es. +39 351 000 0000 oppure 351 000 0000).'
        });
      }

      const phoneLimitErr = checkPhoneLoginRateLimit(`phone:${normalizedPhone}`, 10);
      if (phoneLimitErr) {
        return res.status(429).json({ error: phoneLimitErr });
      }

      const optionalName = typeof req.body?.displayName === 'string' ? req.body.displayName : '';
      const result = await upsertActiveCustomerByPhone(normalizedPhone, rawPhone, optionalName);
      if (result.suspended || !result.customer) {
        return res.status(403).json({
          error: 'Account sospeso dall’amministratore. Contatta Mama Sam Mini Market per assistenza.'
        });
      }

      const { token, expiresAt } = issueCustomerSessionToken(result.customer);
      return res.json({
        success: true,
        isNewAccount: result.isNewAccount,
        token,
        expiresAt,
        customer: result.customer
      });
    });

    // 2. Customer OTP Verification -> Auto-Activate New Account or Log In Existing Account
    app.post('/api/customer/auth/verify-otp', async (req: Request, res: Response) => {
      const normalizedPhone = normalizeCustomerPhone(req.body?.phone);
      const rawCode = String(req.body?.code || '').trim();

      if (!normalizedPhone) {
        return res.status(400).json({ error: 'Numero di telefono non valido.' });
      }
      if (!/^\d{6}$/.test(rawCode)) {
        return res.status(400).json({ error: 'Inserisci il codice OTP a 6 cifre.' });
      }

      let challenge: OtpChallengeRecord | null = null;
      const localChallenges = readData<OtpChallengeRecord[]>('otp_challenges.json', []);
      const localIdx = localChallenges.findIndex(c => c.phone === normalizedPhone && !c.consumedAt);
      if (localIdx >= 0) {
        challenge = localChallenges[localIdx];
      } else if (isServerSupabaseConfigured() && supabaseServer) {
        try {
          const { data } = await supabaseServer
            .from('otp_challenges')
            .select('*')
            .eq('phone', normalizedPhone)
            .is('consumed_at', null)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (data) {
            challenge = {
              id: data.id,
              phone: data.phone,
              salt: data.salt,
              codeHash: data.code_hash,
              attempts: Number(data.attempts || 0),
              expiresAt: data.expires_at,
              consumedAt: data.consumed_at,
              createdAt: data.created_at
            };
          }
        } catch {
          // Ignore
        }
      }

      if (!challenge && req.body?.challengeToken) {
        const stateless = verifyOtpChallengeToken(req.body.challengeToken);
        if (stateless && stateless.phone === normalizedPhone) {
          challenge = stateless;
        }
      }

      if (!challenge) {
        return res.status(400).json({ error: 'Nessun codice di verifica attivo. Richiedi un nuovo codice.' });
      }

      if (new Date(challenge.expiresAt).getTime() < Date.now()) {
        challenge.consumedAt = new Date().toISOString();
        if (localIdx >= 0) writeData('otp_challenges.json', localChallenges);
        return res.status(400).json({ error: 'Codice scaduto. Richiedi un nuovo codice di verifica.' });
      }

      if (challenge.attempts >= 5) {
        challenge.consumedAt = new Date().toISOString();
        if (localIdx >= 0) writeData('otp_challenges.json', localChallenges);
        return res.status(429).json({ error: 'Troppi tentativi errati. Richiedi un nuovo codice OTP.' });
      }

      const isValid = verifyOtpHash(rawCode, challenge.salt, challenge.codeHash);
      if (!isValid) {
        challenge.attempts += 1;
        if (localIdx >= 0) {
          localChallenges[localIdx] = challenge;
          writeData('otp_challenges.json', localChallenges);
        }
        if (isServerSupabaseConfigured() && supabaseServer) {
          try {
            await supabaseServer
              .from('otp_challenges')
              .update({ attempts: challenge.attempts })
              .eq('id', challenge.id);
          } catch {
            // Non-fatal
          }
        }
        const remaining = Math.max(0, 5 - challenge.attempts);
        return res.status(401).json({
          error: remaining > 0
            ? `Codice OTP non corretto. ${remaining} ${remaining === 1 ? 'tentativo rimasto' : 'tentativi rimasti'}.`
            : 'Troppi tentativi errati. Richiedi un nuovo codice OTP.'
        });
      }

      // Consume challenge cleanly so it cannot be replayed
      const nowIso = new Date().toISOString();
      consumedChallengeIds.add(challenge.id);
      challenge.consumedAt = nowIso;
      if (localIdx >= 0) {
        localChallenges[localIdx] = challenge;
        writeData('otp_challenges.json', localChallenges);
      }
      if (isServerSupabaseConfigured() && supabaseServer) {
        try {
          await supabaseServer
            .from('otp_challenges')
            .update({ consumed_at: nowIso })
            .eq('id', challenge.id);
        } catch {
          // Non-fatal
        }
      }

      const result = await upsertActiveCustomerByPhone(normalizedPhone, req.body?.phone);
      if (result.suspended || !result.customer) {
        return res.status(403).json({
          error: 'Account sospeso dall’amministratore. Contatta Mama Sam Mini Market per assistenza.'
        });
      }

      const { token, expiresAt } = issueCustomerSessionToken(result.customer);
      return res.json({
        success: true,
        isNewAccount: result.isNewAccount,
        token,
        expiresAt,
        customer: result.customer
      });
    });

    // 3. Customer Logout
    app.post('/api/customer/auth/logout', (req: Request, res: Response) => {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.substring(7).trim();
        if (token) revokedCustomerTokens.add(token);
      }
      return res.json({ success: true });
    });

    // 4. Customer Profile (Strictly Customer-Scoped, Zero Privilege Escalation)
    app.get('/api/customer/me', requireCustomerAuth, async (req: CustomerAuthRequest, res: Response) => {
      const customer = req.customer!;
      const [notifs, msgs, allOrders] = await Promise.all([
        loadNotificationsForCustomer(customer.id),
        loadMessagesForCustomer(customer.id),
        loadOrdersMerged()
      ]);

      const customerOrders = allOrders.filter(
        o =>
          o.customerId === customer.id ||
          (o.customerPhoneNormalized || normalizeCustomerPhone(o.customerPhone)) === customer.phone
      );

      return res.json({
        ...customer,
        role: 'customer',
        ordersCount: customerOrders.length,
        unreadNotificationsCount: notifs.filter(n => !n.isRead).length,
        unreadMessagesCount: msgs.filter(m => m.senderRole === 'admin' && !m.readByCustomer).length
      });
    });

    app.patch('/api/customer/me', requireCustomerAuth, async (req: CustomerAuthRequest, res: Response) => {
      const customer = req.customer!;
      // Strictly reject attempts to send privileged fields (role, status, permissions, phone)
      if (req.body && ('role' in req.body || 'status' in req.body || 'permissions' in req.body || 'tokenVersion' in req.body)) {
        return res.status(403).json({ error: 'Operazione non consentita: ruolo e stato sono gestiti esclusivamente dal sistema.' });
      }
      const rawName = req.body?.displayName;
      if (typeof rawName !== 'string') {
        return res.status(400).json({ error: 'Inserisci un nome valido.' });
      }
      const cleanName = rawName.trim().substring(0, 80);
      const updated: CustomerRecord = {
        ...customer,
        displayName: cleanName,
        role: 'customer',
        updatedAt: new Date().toISOString()
      };
      await saveCustomerRecord(updated);
      return res.json({ success: true, customer: updated });
    });

    // 5. Customer Own Orders & Tracking
    app.get('/api/customer/orders', requireCustomerAuth, async (req: CustomerAuthRequest, res: Response) => {
      const customer = req.customer!;
      const allOrders = await loadOrdersMerged();
      const myOrders = allOrders.filter(
        o =>
          o.customerId === customer.id ||
          (o.customerPhoneNormalized || normalizeCustomerPhone(o.customerPhone)) === customer.phone
      );
      return res.json(myOrders);
    });

    app.get('/api/customer/orders/:id', requireCustomerAuth, async (req: CustomerAuthRequest, res: Response) => {
      const customer = req.customer!;
      const allOrders = await loadOrdersMerged();
      const order = allOrders.find(o => o.id === req.params.id);
      if (!order) {
        return res.status(404).json({ error: 'Ordine non trovato.' });
      }
      const belongsToCustomer =
        order.customerId === customer.id ||
        (order.customerPhoneNormalized || normalizeCustomerPhone(order.customerPhone)) === customer.phone;
      if (!belongsToCustomer) {
        return res.status(403).json({ error: 'Non sei autorizzato a visualizzare questo ordine.' });
      }
      return res.json(order);
    });

    // 6. Customer Notifications
    app.get('/api/customer/notifications', requireCustomerAuth, async (req: CustomerAuthRequest, res: Response) => {
      const notifs = await loadNotificationsForCustomer(req.customer!.id);
      return res.json(notifs);
    });

    app.patch('/api/customer/notifications/read-all', requireCustomerAuth, async (req: CustomerAuthRequest, res: Response) => {
      const cid = req.customer!.id;
      const all = readData<CustomerNotificationRecord[]>('customer_notifications.json', []);
      let changed = false;
      for (const n of all) {
        if (n.customerId === cid && !n.isRead) {
          n.isRead = true;
          changed = true;
        }
      }
      if (changed) writeData('customer_notifications.json', all);

      if (isServerSupabaseConfigured() && supabaseServer) {
        try {
          await supabaseServer
            .from('customer_notifications')
            .update({ is_read: true })
            .eq('customer_id', cid)
            .eq('is_read', false);
        } catch {
          // Non-fatal
        }
      }
      return res.json({ success: true });
    });

    app.patch('/api/customer/notifications/:id/read', requireCustomerAuth, async (req: CustomerAuthRequest, res: Response) => {
      const cid = req.customer!.id;
      const all = readData<CustomerNotificationRecord[]>('customer_notifications.json', []);
      const idx = all.findIndex(n => n.id === req.params.id);
      if (idx >= 0) {
        if (all[idx].customerId !== cid) {
          return res.status(403).json({ error: 'Accesso negato.' });
        }
        all[idx].isRead = true;
        writeData('customer_notifications.json', all);
      }

      if (isServerSupabaseConfigured() && supabaseServer) {
        try {
          const { data: existing } = await supabaseServer
            .from('customer_notifications')
            .select('customer_id')
            .eq('id', req.params.id)
            .maybeSingle();
          if (existing && existing.customer_id !== cid) {
            return res.status(403).json({ error: 'Accesso negato.' });
          }
          await supabaseServer
            .from('customer_notifications')
            .update({ is_read: true })
            .eq('id', req.params.id)
            .eq('customer_id', cid);
        } catch {
          // Non-fatal
        }
      }
      return res.json({ success: true });
    });

    // 7. Customer Private Chat with Admin
    app.get('/api/customer/messages', requireCustomerAuth, async (req: CustomerAuthRequest, res: Response) => {
      const cid = req.customer!.id;
      const messages = await loadMessagesForCustomer(cid);

      // Mark admin replies as read by customer
      const allLocal = readData<CustomerMessageRecord[]>('customer_messages.json', []);
      let changed = false;
      for (const m of allLocal) {
        if (m.customerId === cid && m.senderRole === 'admin' && !m.readByCustomer) {
          m.readByCustomer = true;
          changed = true;
        }
      }
      if (changed) writeData('customer_messages.json', allLocal);

      if (isServerSupabaseConfigured() && supabaseServer) {
        try {
          await supabaseServer
            .from('customer_messages')
            .update({ read_by_customer: true })
            .eq('customer_id', cid)
            .eq('sender_role', 'admin')
            .eq('read_by_customer', false);
        } catch {
          // Non-fatal
        }
      }

      return res.json(messages.map(m => (m.senderRole === 'admin' ? { ...m, readByCustomer: true } : m)));
    });

    app.post('/api/customer/messages', requireCustomerAuth, async (req: CustomerAuthRequest, res: Response) => {
      const customer = req.customer!;
      const bodyText = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      if (!bodyText || bodyText.length > 1500) {
        return res.status(400).json({ error: 'Scrivi un messaggio valido (max 1500 caratteri).' });
      }

      const msg = await appendMessage({
        customerId: customer.id,
        senderRole: 'customer',
        body: bodyText
      });

      emitRealtimeEvent({
        target: 'admin',
        event: 'chat:message',
        data: {
          ...msg,
          customerPhone: customer.phone,
          customerName: customer.displayName || customer.phone
        }
      });

      return res.status(201).json({ success: true, message: msg });
    });

    // 8. Scoped Stream Tickets & Server-Sent Events (SSE)
    app.post('/api/customer/stream-token', requireCustomerAuth, (req: CustomerAuthRequest, res: Response) => {
      const ticket = issueStreamTicket({ scope: 'customer', customerId: req.customer!.id });
      res.json({ ticket });
    });

    app.post('/api/admin/stream-token', requireAdminAuth, (_req: Request, res: Response) => {
      const ticket = issueStreamTicket({ scope: 'admin' });
      res.json({ ticket });
    });

    app.get('/api/events/stream', (req: Request, res: Response) => {
      const ticketRaw = typeof req.query.ticket === 'string' ? req.query.ticket : '';
      const scope = verifyStreamTicket(ticketRaw);
      if (!scope) {
        return res.status(401).json({ error: 'Ticket stream non valido o scaduto.' });
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const sendSse = (eventName: string, data: any) => {
        try {
          res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
        } catch {
          // Connection closed
        }
      };

      sendSse('connected', { scope: scope.scope, timestamp: new Date().toISOString() });

      const onDispatch = (payload: RealtimePayload) => {
        if (scope.scope === 'admin' && payload.target === 'admin') {
          sendSse(payload.event, payload.data);
        } else if (
          scope.scope === 'customer' &&
          payload.target === 'customer' &&
          payload.customerId === scope.customerId
        ) {
          sendSse(payload.event, payload.data);
        }
      };

      realtimeHub.on('dispatch', onDispatch);
      const heartbeat = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          // Ignore
        }
      }, 25000);

      req.on('close', () => {
        clearInterval(heartbeat);
        realtimeHub.off('dispatch', onDispatch);
      });
    });

    // ----------------- STRICTLY PROTECTED ADMIN CUSTOMER MANAGEMENT & CHAT -----------------
    app.get('/api/admin/customers', requireAdminAuth, async (req: Request, res: Response) => {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const qDigits = q.replace(/\D/g, '');
      const [customers, orders, messages] = await Promise.all([
        loadAllCustomers(),
        loadOrdersMerged(),
        loadAllMessages()
      ]);

      const enriched = customers
        .filter(c => c.role === 'customer')
        .map(c => {
          const cOrders = orders.filter(
            o =>
              o.customerId === c.id ||
              (o.customerPhoneNormalized || normalizeCustomerPhone(o.customerPhone)) === c.phone
          );
          const cMsgs = messages.filter(m => m.customerId === c.id);
          const unreadMessagesCount = cMsgs.filter(m => m.senderRole === 'customer' && !m.readByAdmin).length;
          const totalSpent = Number(
            cOrders
              .filter(o => o.status !== 'cancelled')
              .reduce((s, o) => s + Number(o.total || 0), 0)
              .toFixed(2)
          );
          const lastOrderAt = cOrders[0]?.createdAt || null;

          return {
            ...c,
            ordersCount: cOrders.length,
            totalSpent,
            unreadMessagesCount,
            lastOrderAt
          };
        })
        .filter(c => {
          if (!q) return true;
          const phoneDigits = c.phone.replace(/\D/g, '');
          return (
            c.phone.toLowerCase().includes(q) ||
            (qDigits.length >= 2 && phoneDigits.includes(qDigits)) ||
            (c.displayName || '').toLowerCase().includes(q) ||
            c.id.toLowerCase().includes(q)
          );
        });

      return res.json(enriched);
    });

    app.get('/api/admin/customers/:id', requireAdminAuth, async (req: Request, res: Response) => {
      const customer = await findCustomerById(req.params.id);
      if (!customer || customer.role !== 'customer') {
        return res.status(404).json({ error: 'Cliente non trovato.' });
      }
      const [allOrders, messages, notifications] = await Promise.all([
        loadOrdersMerged(),
        loadMessagesForCustomer(customer.id),
        loadNotificationsForCustomer(customer.id)
      ]);
      const customerOrders = allOrders.filter(
        o =>
          o.customerId === customer.id ||
          (o.customerPhoneNormalized || normalizeCustomerPhone(o.customerPhone)) === customer.phone
      );

      return res.json({
        customer,
        orders: customerOrders,
        messages,
        notifications
      });
    });

    app.patch('/api/admin/customers/:id/status', requireAdminAuth, async (req: Request, res: Response) => {
      const customer = await findCustomerById(req.params.id);
      if (!customer || customer.role !== 'customer') {
        return res.status(404).json({ error: 'Cliente non trovato.' });
      }

      const nextStatus = req.body?.status;
      if (nextStatus !== 'active' && nextStatus !== 'suspended') {
        return res.status(400).json({ error: 'Stato cliente non valido. Usa active o suspended.' });
      }

      const nowIso = new Date().toISOString();
      const updated: CustomerRecord = {
        ...customer,
        role: 'customer',
        status: nextStatus,
        // Increment tokenVersion when suspending so existing customer tokens are invalidated immediately
        tokenVersion: nextStatus === 'suspended' ? Number(customer.tokenVersion || 1) + 1 : Number(customer.tokenVersion || 1),
        updatedAt: nowIso
      };
      await saveCustomerRecord(updated);

      if (nextStatus === 'suspended') {
        suspendedCustomerIds.add(updated.id);
        emitRealtimeEvent({
          target: 'customer',
          customerId: updated.id,
          event: 'account:suspended',
          data: { status: 'suspended' }
        });
      } else {
        suspendedCustomerIds.delete(updated.id);
        await createNotification({
          customerId: updated.id,
          type: 'account_update',
          title: 'Account riattivato',
          body: 'Il tuo account cliente Mama Sam Mini Market è stato riattivato.'
        });
      }

      return res.json({ success: true, customer: updated });
    });

    app.delete('/api/admin/customers/:id', requireAdminAuth, async (req: Request, res: Response) => {
      const targetId = String(req.params.id || '').trim();
      // Hard safeguard: only customer records (cus-*) may ever be deleted here; never admin accounts
      if (!targetId.startsWith('cus-')) {
        return res.status(400).json({ error: 'ID cliente non valido.' });
      }

      const customer = await findCustomerById(targetId);
      if (!customer || customer.role !== 'customer') {
        return res.status(404).json({ error: 'Cliente non trovato.' });
      }

      deletedCustomerIds.add(targetId);

      // Notify connected stream before purging
      emitRealtimeEvent({
        target: 'customer',
        customerId: targetId,
        event: 'account:deleted',
        data: { customerId: targetId }
      });

      // 1. Delete customer profile from JSON
      const customers = readData<CustomerRecord[]>('customers.json', []).filter(c => c.id !== targetId);
      writeData('customers.json', customers);

      // 2. Purge customer notifications, messages, and OTP challenges
      const notifs = readData<CustomerNotificationRecord[]>('customer_notifications.json', []).filter(
        n => n.customerId !== targetId
      );
      writeData('customer_notifications.json', notifs);

      const msgs = readData<CustomerMessageRecord[]>('customer_messages.json', []).filter(
        m => m.customerId !== targetId
      );
      writeData('customer_messages.json', msgs);

      const challenges = readData<OtpChallengeRecord[]>('otp_challenges.json', []).filter(
        c => c.phone !== customer.phone
      );
      writeData('otp_challenges.json', challenges);

      // 3. Unlink customerId on historical orders while keeping store accounting totals intact
      const orders = readData<any[]>('orders.json', []);
      let ordersChanged = false;
      for (const o of orders) {
        if (o.customerId === targetId) {
          o.customerId = null;
          ordersChanged = true;
        }
      }
      if (ordersChanged) writeData('orders.json', orders);

      // 4. Delete from Supabase if configured (never touches user_roles admin records!)
      if (isServerSupabaseConfigured() && supabaseServer) {
        try {
          await supabaseServer.from('orders').update({ customer_id: null }).eq('customer_id', targetId);
          await supabaseServer.from('customer_notifications').delete().eq('customer_id', targetId);
          await supabaseServer.from('customer_messages').delete().eq('customer_id', targetId);
          await supabaseServer.from('otp_challenges').delete().eq('phone', customer.phone);
          await supabaseServer.from('customers').delete().eq('id', targetId).eq('role', 'customer');
        } catch {
          // Non-fatal
        }
      }

      return res.json({ success: true, deletedCustomerId: targetId });
    });

    // Admin Conversations & Inbox
    app.get('/api/admin/conversations', requireAdminAuth, async (req: Request, res: Response) => {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const qDigits = q.replace(/\D/g, '');
      const [customers, allMessages] = await Promise.all([loadAllCustomers(), loadAllMessages()]);

      const summaries = customers
        .filter(c => c.role === 'customer')
        .map(c => {
          const thread = allMessages.filter(m => m.customerId === c.id);
          const lastMsg = thread.length > 0 ? thread[thread.length - 1] : null;
          const unreadCount = thread.filter(m => m.senderRole === 'customer' && !m.readByAdmin).length;
          return {
            customerId: c.id,
            customerPhone: c.phone,
            customerName: c.displayName || c.phone,
            customerStatus: c.status,
            lastMessage: lastMsg ? lastMsg.body : '',
            lastMessageAt: lastMsg ? lastMsg.createdAt : null,
            lastSenderRole: lastMsg ? lastMsg.senderRole : null,
            unreadCount,
            totalMessages: thread.length
          };
        })
        .filter(conv => {
          if (!q) return true;
          const phoneDigits = conv.customerPhone.replace(/\D/g, '');
          return (
            conv.customerPhone.toLowerCase().includes(q) ||
            (qDigits.length >= 2 && phoneDigits.includes(qDigits)) ||
            conv.customerName.toLowerCase().includes(q)
          );
        })
        .sort((a, b) => {
          if (b.unreadCount !== a.unreadCount) return b.unreadCount - a.unreadCount;
          if (a.lastMessageAt && b.lastMessageAt) {
            return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
          }
          if (a.lastMessageAt) return -1;
          if (b.lastMessageAt) return 1;
          return a.customerName.localeCompare(b.customerName);
        });

      return res.json(summaries);
    });

    app.get('/api/admin/conversations/:customerId/messages', requireAdminAuth, async (req: Request, res: Response) => {
      const customer = await findCustomerById(req.params.customerId);
      if (!customer || customer.role !== 'customer') {
        return res.status(404).json({ error: 'Cliente non trovato.' });
      }
      const messages = await loadMessagesForCustomer(customer.id);

      const allLocal = readData<CustomerMessageRecord[]>('customer_messages.json', []);
      let changed = false;
      for (const m of allLocal) {
        if (m.customerId === customer.id && m.senderRole === 'customer' && !m.readByAdmin) {
          m.readByAdmin = true;
          changed = true;
        }
      }
      if (changed) writeData('customer_messages.json', allLocal);

      if (isServerSupabaseConfigured() && supabaseServer) {
        try {
          await supabaseServer
            .from('customer_messages')
            .update({ read_by_admin: true })
            .eq('customer_id', customer.id)
            .eq('sender_role', 'customer')
            .eq('read_by_admin', false);
        } catch {
          // Non-fatal
        }
      }

      return res.json(messages.map(m => (m.senderRole === 'customer' ? { ...m, readByAdmin: true } : m)));
    });

    app.post('/api/admin/conversations/:customerId/messages', requireAdminAuth, async (req: Request, res: Response) => {
      const customer = await findCustomerById(req.params.customerId);
      if (!customer || customer.role !== 'customer') {
        return res.status(404).json({ error: 'Cliente non trovato.' });
      }

      const bodyText = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      if (!bodyText || bodyText.length > 1500) {
        return res.status(400).json({ error: 'Scrivi una risposta valida (max 1500 caratteri).' });
      }

      const msg = await appendMessage({
        customerId: customer.id,
        senderRole: 'admin',
        body: bodyText
      });

      await createNotification({
        customerId: customer.id,
        type: 'new_message',
        title: 'Nuovo messaggio da Mama Sam',
        body: bodyText.length > 120 ? `${bodyText.slice(0, 117)}...` : bodyText
      });

      emitRealtimeEvent({
        target: 'customer',
        customerId: customer.id,
        event: 'chat:message',
        data: msg
      });

      return res.status(201).json({ success: true, message: msg });
    });
  }

  return {
    registerRoutes,
    resolveCheckoutCustomer,
    linkOrderToCustomerAndNotify,
    notifyCustomerOnOrderStatusChange,
    loadAllCustomers,
    loadOrdersMerged,
    mergeOrdersList
  };
}
