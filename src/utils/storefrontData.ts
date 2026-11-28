import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { Product, Recipe, Review, StoreSettings } from '../types';

async function fetchJsonStrict<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) return null;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return null;
    }
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function mapSupabaseProduct(row: any): Product {
  return {
    id: row.id,
    itemNumber: row.item_number != null ? Number(row.item_number) : undefined,
    name: row.name,
    brand: row.brand || 'Non identificata',
    category: row.category,
    origin: row.origin || 'Importato',
    subCategory: row.sub_category,
    price: row.price != null ? Number(row.price) : null,
    originalPrice: row.original_price != null ? Number(row.original_price) : undefined,
    observedPrice: row.observed_price || null,
    priceStatus: row.price_status || (row.price != null ? 'confirmed' : 'unreadable'),
    verificationStatus: row.verification_status || 'da_verificare',
    packageSize: row.package_size || 'Formato da verificare',
    image:
      (!row.image_status || row.image_status === 'missing') &&
      typeof row.image === 'string' &&
      row.image.startsWith('cat')
        ? ''
        : (row.image ?? ''),
    imageStatus: row.image_status || 'missing',
    imageStoragePath: row.image_storage_path || null,
    gallery: Array.isArray(row.gallery) ? row.gallery : [],
    description: row.description || '',
    stock: row.stock != null ? Number(row.stock) : null,
    isAvailable: Boolean(row.is_available),
    featured: Boolean(row.featured),
    salesRank: Number(row.sales_rank ?? 0),
    ingredients: row.ingredients || row.expected_ingredients || '',
    expectedIngredients: row.expected_ingredients || row.ingredients || '',
    allergenInfo: row.allergen_info || row.allergens_alert || '',
    allergensAlert: row.allergens_alert || row.allergen_info || '',
    dietaryInfo: row.dietary_info || {},
    barcode: row.barcode || null,
    sku: row.sku || '',
    notes: row.notes || '',
    isNewArrival: Boolean(row.is_new_arrival),
    isDiscounted: Boolean(row.is_discounted),
    discountActive: row.discount_active !== false,
    discountStartDate: row.discount_start_date || undefined,
    discountEndDate: row.discount_end_date || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function fetchSettingsWithFallback(): Promise<StoreSettings | null> {
  const apiData = await fetchJsonStrict<StoreSettings>('/api/settings');
  if (apiData && typeof apiData === 'object' && apiData.storeName) {
    return apiData;
  }

  if (isSupabaseConfigured() && supabase) {
    try {
      const { data, error } = await supabase
        .from('store_settings')
        .select('*')
        .eq('id', 'primary')
        .maybeSingle();
      if (!error && data) {
        return {
          announcement: data.announcement,
          announcementActive: data.announcement_active,
          storeName: data.store_name,
          address: data.address,
          googleMapsUrl: data.google_maps_url,
          phone1: data.phone1,
          phone2: data.phone2,
          whatsappNumber: data.whatsapp_number,
          email: data.email,
          hoursMonSat: data.hours_mon_sat,
          hoursSun: data.hours_sun,
          pickupEstimatedMinutes: data.pickup_estimated_minutes
        };
      }
    } catch {
      // Fall through to static fallback
    }
  }

  return fetchJsonStrict<StoreSettings>('/fallback-data/settings.json');
}

async function fetchCategoriesWithFallback(): Promise<any[] | null> {
  const apiData = await fetchJsonStrict<any[]>('/api/categories');
  if (Array.isArray(apiData) && apiData.length > 0) {
    return apiData;
  }

  if (isSupabaseConfigured() && supabase) {
    try {
      const { data, error } = await supabase
        .from('categories')
        .select('*')
        .order('name', { ascending: true });
      if (!error && Array.isArray(data) && data.length > 0) {
        return data.map((c: any) => ({
          id: c.id,
          name: c.name,
          summary: c.summary || '',
          image: c.image || '',
          itemCount: Number(c.item_count ?? c.itemCount ?? 0)
        }));
      }
    } catch {
      // Fall through to static fallback
    }
  }

  return fetchJsonStrict<any[]>('/fallback-data/categories.json');
}

async function fetchRecipesWithFallback(): Promise<Recipe[] | null> {
  const apiData = await fetchJsonStrict<Recipe[]>('/api/recipes');
  if (Array.isArray(apiData) && apiData.length > 0) {
    return apiData;
  }

  if (isSupabaseConfigured() && supabase) {
    try {
      const { data, error } = await supabase
        .from('recipes')
        .select('*')
        .order('id', { ascending: true });
      if (!error && Array.isArray(data) && data.length > 0) {
        return data.map((r: any) => ({
          id: r.id,
          title: r.title,
          region: r.region || '',
          difficulty: r.difficulty || '',
          prepTime: r.prep_time || '',
          description: r.description || '',
          image: r.image || '',
          totalPrice: Number(r.total_price || 0),
          ingredients: Array.isArray(r.ingredients) ? r.ingredients : [],
          cookingMethod: Array.isArray(r.cooking_method) ? r.cooking_method : []
        }));
      }
    } catch {
      // Fall through to static fallback
    }
  }

  return fetchJsonStrict<Recipe[]>('/fallback-data/recipes.json');
}

async function fetchReviewsWithFallback(): Promise<Review[] | null> {
  const apiData = await fetchJsonStrict<Review[]>('/api/reviews');
  if (Array.isArray(apiData) && apiData.length > 0) {
    return apiData;
  }

  if (isSupabaseConfigured() && supabase) {
    try {
      const { data, error } = await supabase
        .from('reviews')
        .select('*')
        .order('id', { ascending: true });
      if (!error && Array.isArray(data) && data.length > 0) {
        return data.map((r: any) => ({
          id: r.id,
          author: r.author,
          stats: r.stats || '',
          rating: Number(r.rating || 5),
          content: r.content,
          storeResponse: r.store_response || undefined
        }));
      }
    } catch {
      // Fall through to static fallback
    }
  }

  return fetchJsonStrict<Review[]>('/fallback-data/reviews.json');
}

async function fetchProductsWithFallback(): Promise<Product[] | null> {
  const apiData = await fetchJsonStrict<Product[]>('/api/products');
  if (Array.isArray(apiData) && apiData.length > 0) {
    return apiData;
  }

  if (isSupabaseConfigured() && supabase) {
    try {
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .order('item_number', { ascending: true, nullsFirst: false });
      if (!error && Array.isArray(data) && data.length > 0) {
        return data.map(mapSupabaseProduct);
      }
    } catch {
      // Fall through to static fallback
    }
  }

  return fetchJsonStrict<Product[]>('/fallback-data/products.json');
}

export async function loadStorefrontDataset(): Promise<{
  settings: StoreSettings | null;
  categories: any[] | null;
  recipes: Recipe[] | null;
  reviews: Review[] | null;
  products: Product[] | null;
}> {
  const [settings, categories, recipes, reviews, products] = await Promise.all([
    fetchSettingsWithFallback(),
    fetchCategoriesWithFallback(),
    fetchRecipesWithFallback(),
    fetchReviewsWithFallback(),
    fetchProductsWithFallback()
  ]);

  return {
    settings,
    categories,
    recipes,
    reviews,
    products
  };
}
