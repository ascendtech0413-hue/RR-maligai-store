import { supabase } from './supabaseClient';

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in frontend/.env.');
  }
  return supabase;
}

function normalizeProduct(row) {
  const extraBarcodes = Array.isArray(row.product_barcodes)
    ? row.product_barcodes.map((b) => ({ id: b.id, barcode: b.barcode }))
    : [];
  const allBarcodes = [
    row.barcode,
    row.alternate_barcode,
    ...extraBarcodes.map((b) => b.barcode)
  ].filter(Boolean);

  return {
    id: row.id,
    product_name: row.product_name,
    barcode: row.barcode || null,
    alternate_barcode: row.alternate_barcode || null,
    extra_barcodes: extraBarcodes,
    all_barcodes: [...new Set(allBarcodes)],
    category_id: row.category_id || null,
    category_name: row.categories?.name || 'Uncategorized',
    selling_price: Number(row.selling_price).toFixed(2),
    purchase_price: row.purchase_price !== null && row.purchase_price !== undefined
      ? Number(row.purchase_price).toFixed(2)
      : '',
    stock_quantity: Number(row.stock_quantity),
    unit_type: row.unit_type,
    low_stock_limit: Number(row.low_stock_limit),
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

// ---------------- Categories ----------------

export async function listCategories() {
  const client = requireClient();
  const { data, error } = await client
    .from('categories')
    .select('id, name, description, created_at')
    .order('name', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function createCategory({ name, description }) {
  const client = requireClient();
  const { data, error } = await client
    .from('categories')
    .insert({ name: name.trim(), description: description?.trim() || null })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateCategory(id, { name, description }) {
  const client = requireClient();
  const { data, error } = await client
    .from('categories')
    .update({ name: name.trim(), description: description?.trim() || null })
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteCategory(id) {
  const client = requireClient();
  const { error } = await client.from('categories').delete().eq('id', id);
  if (error) throw error;
}

// ---------------- Products ----------------

const PRODUCT_SELECT = `
  id, product_name, barcode, alternate_barcode, category_id,
  selling_price, purchase_price, stock_quantity, unit_type,
  low_stock_limit, is_active, created_at, updated_at,
  categories ( id, name ),
  product_barcodes ( id, barcode )
`;

export async function listProducts({ search = '', includeInactive = false, lowStockOnly = false } = {}) {
  const client = requireClient();
  let query = client.from('products').select(PRODUCT_SELECT).order('product_name', { ascending: true });

  if (!includeInactive) {
    query = query.eq('is_active', true);
  }

  const trimmed = search.trim();
  if (trimmed) {
    const pattern = `%${trimmed}%`;
    query = query.or(
      `product_name.ilike.${pattern},barcode.ilike.${pattern},alternate_barcode.ilike.${pattern}`
    );
  }

  const { data, error } = await query;
  if (error) throw error;

  let normalized = (data || []).map(normalizeProduct);

  // Also include extra barcodes match when searching
  if (trimmed) {
    const { data: extraHits } = await client
      .from('product_barcodes')
      .select('product_id')
      .ilike('barcode', `%${trimmed}%`);
    if (extraHits?.length) {
      const existingIds = new Set(normalized.map((p) => p.id));
      const missingIds = extraHits.map((h) => h.product_id).filter((id) => !existingIds.has(id));
      if (missingIds.length) {
        let extraQuery = client.from('products').select(PRODUCT_SELECT).in('id', missingIds);
        if (!includeInactive) extraQuery = extraQuery.eq('is_active', true);
        const { data: extraRows } = await extraQuery;
        normalized = [...normalized, ...(extraRows || []).map(normalizeProduct)];
      }
    }
  }

  if (lowStockOnly) {
    normalized = normalized.filter((p) => p.stock_quantity <= p.low_stock_limit);
  }

  return normalized;
}

export async function findProductByBarcode(rawBarcode) {
  const client = requireClient();
  const barcode = String(rawBarcode || '').trim();
  if (!barcode) return null;

  // 1. Check primary barcode or alternate_barcode on products
  const { data: direct, error } = await client
    .from('products')
    .select(PRODUCT_SELECT)
    .eq('is_active', true)
    .or(`barcode.eq.${barcode},alternate_barcode.eq.${barcode}`)
    .limit(1);

  if (error) throw error;
  if (direct && direct.length > 0) {
    return normalizeProduct(direct[0]);
  }

  // 2. Check extra product_barcodes table
  const { data: extra, error: extraErr } = await client
    .from('product_barcodes')
    .select('product_id')
    .eq('barcode', barcode)
    .limit(1);

  if (extraErr) throw extraErr;
  if (extra && extra.length > 0) {
    const { data: prod, error: prodErr } = await client
      .from('products')
      .select(PRODUCT_SELECT)
      .eq('id', extra[0].product_id)
      .eq('is_active', true)
      .limit(1);
    if (prodErr) throw prodErr;
    if (prod && prod.length > 0) return normalizeProduct(prod[0]);
  }

  return null;
}

export async function createProduct(payload) {
  const client = requireClient();
  const cleanPayload = {
    product_name: payload.product_name.trim(),
    barcode: payload.barcode?.trim() || null,
    alternate_barcode: payload.alternate_barcode?.trim() || null,
    category_id: payload.category_id || null,
    selling_price: Number(payload.selling_price),
    purchase_price: payload.purchase_price !== '' && payload.purchase_price !== null && payload.purchase_price !== undefined
      ? Number(payload.purchase_price)
      : null,
    stock_quantity: Number(payload.stock_quantity || 0),
    unit_type: payload.unit_type || 'piece',
    low_stock_limit: Number(payload.low_stock_limit ?? 5),
    is_active: payload.is_active !== false
  };

  const { data, error } = await client
    .from('products')
    .insert(cleanPayload)
    .select(PRODUCT_SELECT)
    .single();
  if (error) throw error;
  return normalizeProduct(data);
}

export async function updateProduct(id, payload) {
  const client = requireClient();
  const cleanPayload = {};
  if (payload.product_name !== undefined) cleanPayload.product_name = payload.product_name.trim();
  if (payload.barcode !== undefined) cleanPayload.barcode = payload.barcode?.trim() || null;
  if (payload.alternate_barcode !== undefined) cleanPayload.alternate_barcode = payload.alternate_barcode?.trim() || null;
  if (payload.category_id !== undefined) cleanPayload.category_id = payload.category_id || null;
  if (payload.selling_price !== undefined) cleanPayload.selling_price = Number(payload.selling_price);
  if (payload.purchase_price !== undefined) {
    cleanPayload.purchase_price =
      payload.purchase_price !== '' && payload.purchase_price !== null
        ? Number(payload.purchase_price)
        : null;
  }
  if (payload.stock_quantity !== undefined) cleanPayload.stock_quantity = Number(payload.stock_quantity);
  if (payload.unit_type !== undefined) cleanPayload.unit_type = payload.unit_type;
  if (payload.low_stock_limit !== undefined) cleanPayload.low_stock_limit = Number(payload.low_stock_limit);
  if (payload.is_active !== undefined) cleanPayload.is_active = Boolean(payload.is_active);

  const { data, error } = await client
    .from('products')
    .update(cleanPayload)
    .eq('id', id)
    .select(PRODUCT_SELECT)
    .single();
  if (error) throw error;
  return normalizeProduct(data);
}

export async function deleteProduct(id) {
  const client = requireClient();
  const { error } = await client.from('products').delete().eq('id', id);
  if (error) throw error;
}

export async function addExtraBarcode(productId, barcode) {
  const client = requireClient();
  const { data, error } = await client
    .from('product_barcodes')
    .insert({ product_id: productId, barcode: barcode.trim() })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function removeExtraBarcode(barcodeId) {
  const client = requireClient();
  const { error } = await client.from('product_barcodes').delete().eq('id', barcodeId);
  if (error) throw error;
}

export function formatSupabaseError(err, fallback = 'Supabase request failed.') {
  if (!err) return fallback;
  if (err.code === '23505') return 'That name or barcode is already registered to another product.';
  if (err.code === '23514') return 'Check your input values (price must be > 0, stock >= 0, distinct barcodes).';
  if (err.code === '42501') return 'Permission denied by Supabase security policy (admin role required).';
  return err.message || fallback;
}
