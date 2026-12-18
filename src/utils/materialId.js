export const MATERIAL_ID_MIN = 100000;
export const MATERIAL_ID_MAX = 999999;

export const isMaterialId = (value) => /^[1-9]\d{5}$/.test(String(value ?? '').trim());

export function materialIdForProduct(product) {
  const id = String(product?.materialId ?? '').trim();
  return isMaterialId(id) ? id : '';
}

export const materialIdNumber = (value) => (isMaterialId(value) ? Number(value) : 0);

export function findProductByMaterialId(products, value) {
  const key = String(value || '').trim().toLowerCase();
  if (!isMaterialId(key)) return null;
  return (products || []).find((product) => materialIdForProduct(product).toLowerCase() === key) || null;
}
