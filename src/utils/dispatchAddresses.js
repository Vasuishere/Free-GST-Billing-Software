// Helpers for managing multiple dispatch / warehouse addresses on a business profile.
// Primary address remains on profile.{address, city, pin, state} (registered for GST).
// Additional dispatch addresses live in profile.dispatchAddresses[], with backward
// compatibility for legacy single-godown fields (profile.useWarehouse / warehouse*).

export const getDispatchAddresses = (profile) => {
  if (Array.isArray(profile?.dispatchAddresses)) return profile.dispatchAddresses;
  if (
    profile?.useWarehouse ||
    profile?.warehouseAddress ||
    profile?.warehouseCity ||
    profile?.warehousePin ||
    profile?.warehouseState
  ) {
    return [
      {
        id: 'godown',
        label: 'Godown / Warehouse',
        address: profile.warehouseAddress || '',
        city: profile.warehouseCity || '',
        pin: profile.warehousePin || '',
        state: profile.warehouseState || '',
      },
    ];
  }
  return [];
};

export const getDefaultDispatchId = (profile) => {
  const list = getDispatchAddresses(profile);
  if (profile?.defaultDispatchId !== undefined) {
    if (!profile.defaultDispatchId || profile.defaultDispatchId === 'office') return 'office';
    return list.some((a) => a.id === profile.defaultDispatchId) ? profile.defaultDispatchId : 'office';
  }
  if (profile?.useWarehouse && list.some((a) => a.id === 'godown')) return 'godown';
  return 'office';
};

export const resolveDispatchSelection = (profile, dispatchFrom) => {
  const list = getDispatchAddresses(profile);
  const targetId = dispatchFrom || getDefaultDispatchId(profile);
  if (!targetId || targetId === 'office') return 'office';
  if (list.some((a) => a.id === targetId)) return targetId;
  if (targetId === 'godown' && list.length > 0) return list[0].id;
  return 'office';
};

export const resolveDispatchAddress = (profile, dispatchFrom) => {
  const id = resolveDispatchSelection(profile, dispatchFrom);
  if (id === 'office') {
    return {
      isDispatch: false,
      id: 'office',
      label: 'Primary address (GST)',
      address: profile?.address || '',
      city: profile?.city || '',
      state: profile?.state || '',
      pin: profile?.pin || '',
    };
  }
  const list = getDispatchAddresses(profile);
  const found = list.find((a) => a.id === id);
  return {
    isDispatch: true,
    id: found.id,
    label: (found.label || '').trim() || 'Warehouse',
    address: (found.address || '').trim(),
    city: (found.city || '').trim(),
    state: found.state || '',
    pin: String(found.pin || '').trim(),
  };
};

export const createEmptyDispatchAddress = (existingCount = 0) => ({
  id: `disp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
  label: existingCount === 0 ? 'Warehouse' : `Dispatch ${existingCount + 1}`,
  address: '',
  city: '',
  pin: '',
  state: '',
});
