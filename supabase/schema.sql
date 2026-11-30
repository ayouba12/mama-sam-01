-- ====================================================================
-- MAMA SAM AFRICAN & CARIBBEAN SUPERMARKET - SUPABASE POSTGRESQL SCHEMA
-- ====================================================================
-- Version: 1.0.0
-- Compatible with: Supabase PostgreSQL (with PostgREST & Auth)
-- Features: Row Level Security (RLS), RBAC, In-Store Pickup, Storage Policies
-- ====================================================================

-- 1. Enable Required Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- --------------------------------------------------------------------
-- 2. User Roles Table (Admin Role-Based Access Control)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE UNIQUE,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'staff')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

-- Helper security definer function to check if the current requester is an active admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 
    FROM public.user_roles 
    WHERE user_id = auth.uid() 
      AND role = 'admin'
  );
$$;

-- RLS for user_roles: only admins can view or modify roles; self-promotion is blocked
DROP POLICY IF EXISTS "user_roles_select_admin" ON public.user_roles;
CREATE POLICY "user_roles_select_admin" ON public.user_roles
  FOR SELECT TO authenticated
  USING (public.is_admin() OR auth.uid() = user_id);

DROP POLICY IF EXISTS "user_roles_modify_admin" ON public.user_roles;
CREATE POLICY "user_roles_modify_admin" ON public.user_roles
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- --------------------------------------------------------------------
-- 3. Categories Table
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  summary TEXT,
  image TEXT,
  item_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

-- Public can read categories; only admins can insert/update/delete
DROP POLICY IF EXISTS "categories_public_read" ON public.categories;
CREATE POLICY "categories_public_read" ON public.categories
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "categories_admin_all" ON public.categories;
CREATE POLICY "categories_admin_all" ON public.categories
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- --------------------------------------------------------------------
-- 4. Products Table
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  id TEXT PRIMARY KEY,
  item_number INTEGER,
  name TEXT NOT NULL,
  brand TEXT,
  category TEXT NOT NULL,
  origin TEXT NOT NULL DEFAULT 'Importato',
  sub_category TEXT,
  price NUMERIC(10, 2) CHECK (price IS NULL OR price >= 0),
  observed_price TEXT,
  price_status TEXT DEFAULT 'da_verificare',
  purchase_price NUMERIC(10, 2) CHECK (purchase_price IS NULL OR purchase_price >= 0),
  original_price NUMERIC(10, 2) CHECK (original_price IS NULL OR original_price > 0),
  verification_status TEXT NOT NULL DEFAULT 'da_verificare' CHECK (verification_status IN ('da_verificare', 'in_revisione', 'verificato_etichetta', 'da_identificare')),
  package_size TEXT NOT NULL DEFAULT '1 pz',
  image TEXT NOT NULL,
  image_storage_path TEXT,
  image_status TEXT NOT NULL DEFAULT 'needs_review' CHECK (image_status IN ('verified', 'needs_review', 'missing')),
  gallery TEXT[] DEFAULT '{}',
  description TEXT,
  stock INTEGER CHECK (stock IS NULL OR stock >= 0),
  is_available BOOLEAN NOT NULL DEFAULT true,
  featured BOOLEAN DEFAULT false,
  sales_rank INTEGER DEFAULT 0,
  ingredients TEXT,
  expected_ingredients TEXT,
  allergen_info TEXT,
  allergens_alert TEXT,
  dietary_info JSONB DEFAULT '{}'::jsonb,
  sku TEXT,
  barcode TEXT,
  notes TEXT,
  is_new_arrival BOOLEAN DEFAULT false,
  is_discounted BOOLEAN DEFAULT false,
  discount_active BOOLEAN DEFAULT true,
  discount_start_date TIMESTAMPTZ,
  discount_end_date TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_products_category ON public.products(category);
CREATE INDEX IF NOT EXISTS idx_products_verification ON public.products(verification_status);
CREATE INDEX IF NOT EXISTS idx_products_item_number ON public.products(item_number);
CREATE INDEX IF NOT EXISTS idx_products_is_available ON public.products(is_available);
CREATE INDEX IF NOT EXISTS idx_products_stock ON public.products(stock);

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

-- Public can read all active products; admins have full CRUD
DROP POLICY IF EXISTS "products_public_read" ON public.products;
CREATE POLICY "products_public_read" ON public.products
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "products_admin_all" ON public.products;
CREATE POLICY "products_admin_all" ON public.products
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- --------------------------------------------------------------------
-- 5. Orders Table (In-Store Pickup Only)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
  id TEXT PRIMARY KEY,
  order_number TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'preparing', 'ready', 'completed', 'collected', 'cancelled')),
  customer_id TEXT,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_phone_normalized TEXT,
  customer_email TEXT,
  pickup_time_preference TEXT NOT NULL,
  customer_note TEXT,
  subtotal NUMERIC(10, 2) NOT NULL CHECK (subtotal >= 0),
  total NUMERIC(10, 2) NOT NULL CHECK (total >= 0),
  payment_method TEXT NOT NULL DEFAULT 'Pay at Store (Cash / Card / Satispay)',
  staff_notes TEXT,
  status_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS customer_id TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS customer_phone_normalized TEXT;

CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON public.orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_phone_norm ON public.orders(customer_phone_normalized);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders(created_at DESC);

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

-- Anonymous and authenticated customers can create their own order
DROP POLICY IF EXISTS "orders_insert_checkout" ON public.orders;
CREATE POLICY "orders_insert_checkout" ON public.orders
  FOR INSERT TO anon, authenticated
  WITH CHECK (true);

-- Only authorized administrators can view all orders (prevents customers from viewing other customers' personal info)
DROP POLICY IF EXISTS "orders_select_admin" ON public.orders;
CREATE POLICY "orders_select_admin" ON public.orders
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- Only administrators can update order status or delete orders
DROP POLICY IF EXISTS "orders_modify_admin" ON public.orders;
CREATE POLICY "orders_modify_admin" ON public.orders
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "orders_delete_admin" ON public.orders;
CREATE POLICY "orders_delete_admin" ON public.orders
  FOR DELETE TO authenticated
  USING (public.is_admin());

-- --------------------------------------------------------------------
-- 6. Order Items Table
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id TEXT NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  package_size TEXT NOT NULL,
  unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  line_total NUMERIC(10, 2) NOT NULL CHECK (line_total >= 0),
  image TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items(order_id);

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

-- Customers can insert items during checkout
DROP POLICY IF EXISTS "order_items_insert_checkout" ON public.order_items;
CREATE POLICY "order_items_insert_checkout" ON public.order_items
  FOR INSERT TO anon, authenticated
  WITH CHECK (true);

-- Only admins can inspect order items
DROP POLICY IF EXISTS "order_items_select_admin" ON public.order_items;
CREATE POLICY "order_items_select_admin" ON public.order_items
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- --------------------------------------------------------------------
-- 7. Store Settings Table
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.store_settings (
  id TEXT PRIMARY KEY DEFAULT 'primary',
  announcement TEXT NOT NULL,
  announcement_active BOOLEAN NOT NULL DEFAULT true,
  store_name TEXT NOT NULL,
  address TEXT NOT NULL,
  google_maps_url TEXT NOT NULL,
  phone1 TEXT NOT NULL,
  phone2 TEXT NOT NULL,
  whatsapp_number TEXT NOT NULL,
  email TEXT NOT NULL,
  hours_mon_sat TEXT NOT NULL,
  hours_sun TEXT NOT NULL,
  pickup_estimated_minutes INTEGER NOT NULL DEFAULT 30,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "settings_public_read" ON public.store_settings;
CREATE POLICY "settings_public_read" ON public.store_settings
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "settings_admin_update" ON public.store_settings;
CREATE POLICY "settings_admin_update" ON public.store_settings
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- --------------------------------------------------------------------
-- 7b. Recipes Table
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.recipes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  region TEXT,
  difficulty TEXT,
  prep_time TEXT,
  description TEXT,
  image TEXT,
  total_price NUMERIC(10, 2) DEFAULT 0,
  ingredients JSONB NOT NULL DEFAULT '[]'::jsonb,
  cooking_method JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.recipes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "recipes_public_read" ON public.recipes;
CREATE POLICY "recipes_public_read" ON public.recipes
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "recipes_admin_all" ON public.recipes;
CREATE POLICY "recipes_admin_all" ON public.recipes
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- --------------------------------------------------------------------
-- 7c. Reviews Table
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reviews (
  id TEXT PRIMARY KEY,
  author TEXT NOT NULL,
  stats TEXT,
  rating INTEGER NOT NULL DEFAULT 5 CHECK (rating BETWEEN 1 AND 5),
  content TEXT NOT NULL,
  store_response TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reviews_public_read" ON public.reviews;
CREATE POLICY "reviews_public_read" ON public.reviews
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "reviews_admin_all" ON public.reviews;
CREATE POLICY "reviews_admin_all" ON public.reviews
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- --------------------------------------------------------------------
-- 7d. Push Subscriptions Table
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id TEXT PRIMARY KEY,
  endpoint TEXT UNIQUE NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  topic_new_arrivals BOOLEAN NOT NULL DEFAULT true,
  topic_store_hours BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "push_subscriptions_admin_all" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_admin_all" ON public.push_subscriptions
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- --------------------------------------------------------------------
-- 8. Storage Bucket Policies: 'product-images'
-- --------------------------------------------------------------------
-- Create storage bucket if storage schema is available
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  true,
  8388608, -- 8MB
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/jpg', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 8388608,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/jpg', 'image/gif'];

-- Storage RLS: Public can view images; only admins can upload/update/delete
DROP POLICY IF EXISTS "product_images_public_read" ON storage.objects;
CREATE POLICY "product_images_public_read" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'product-images');

DROP POLICY IF EXISTS "product_images_admin_upload" ON storage.objects;
CREATE POLICY "product_images_admin_upload" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'product-images' AND public.is_admin());

DROP POLICY IF EXISTS "product_images_admin_update" ON storage.objects;
CREATE POLICY "product_images_admin_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'product-images' AND public.is_admin());

DROP POLICY IF EXISTS "product_images_admin_delete" ON storage.objects;
CREATE POLICY "product_images_admin_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'product-images' AND public.is_admin());

-- --------------------------------------------------------------------
-- 9. Function to decrement product stock during order placement
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.decrement_product_stock(p_product_id TEXT, p_quantity INTEGER)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.products
  SET stock = GREATEST(0, stock - p_quantity),
      is_available = CASE WHEN stock - p_quantity <= 0 THEN false ELSE is_available END,
      updated_at = timezone('utc'::text, now())
  WHERE id = p_product_id;
END;
$$;

REVOKE ALL ON FUNCTION public.decrement_product_stock(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.decrement_product_stock(TEXT, INTEGER) TO service_role;

-- --------------------------------------------------------------------
-- 10. Customer Accounts, Phone OTP Challenges, Notifications & Private Chat
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customers (
  id TEXT PRIMARY KEY,
  phone TEXT UNIQUE NOT NULL,
  phone_raw TEXT,
  display_name TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role = 'customer'),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  token_version INTEGER NOT NULL DEFAULT 1,
  phone_verified_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_customers_phone ON public.customers(phone);
CREATE INDEX IF NOT EXISTS idx_customers_status ON public.customers(status);

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;

-- Only admins can manage customer accounts directly via authenticated SQL client; server service_role handles OTP login
DROP POLICY IF EXISTS "customers_admin_all" ON public.customers;
CREATE POLICY "customers_admin_all" ON public.customers
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- OTP Verification Challenges (Strict server-only access via service_role; zero public access)
CREATE TABLE IF NOT EXISTS public.otp_challenges (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_otp_challenges_phone ON public.otp_challenges(phone);
ALTER TABLE public.otp_challenges ENABLE ROW LEVEL SECURITY;

-- Customer In-App Notifications
CREATE TABLE IF NOT EXISTS public.customer_notifications (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('order_confirmed', 'order_status', 'order_ready', 'new_message', 'account_update')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  order_id TEXT,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_customer_notifications_cid ON public.customer_notifications(customer_id, created_at DESC);
ALTER TABLE public.customer_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customer_notifications_admin_all" ON public.customer_notifications;
CREATE POLICY "customer_notifications_admin_all" ON public.customer_notifications
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Private Customer <-> Admin Messages
CREATE TABLE IF NOT EXISTS public.customer_messages (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('customer', 'admin')),
  body TEXT NOT NULL,
  read_by_customer BOOLEAN NOT NULL DEFAULT false,
  read_by_admin BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_customer_messages_cid ON public.customer_messages(customer_id, created_at ASC);
ALTER TABLE public.customer_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customer_messages_admin_all" ON public.customer_messages;
CREATE POLICY "customer_messages_admin_all" ON public.customer_messages
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
