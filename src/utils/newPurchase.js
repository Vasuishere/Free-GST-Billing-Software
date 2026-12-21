// v1.10.88 - Ctrl+Alt+N and Ctrl+K "New purchase bill" (App.jsx): the flag
// a freshly opened Purchases screen takes, and the event an open one hears
// (components/PurchaseBills.jsx). Kept apart so App does not load that screen.
export const NEW_PURCHASE_KEY = 'gst_newPurchase';
export const NEW_PURCHASE_EVENT = 'fgsb:new-purchase';
export const OPEN_PURCHASE_KEY = 'gst_openPurchaseId';
export const OPEN_PURCHASE_EVENT = 'fgsb:open-purchase';

// Reads and clears the flag: true once per request.
export const takeNewPurchase = () => {
  try {
    const on = sessionStorage.getItem(NEW_PURCHASE_KEY) === '1';
    sessionStorage.removeItem(NEW_PURCHASE_KEY);
    return on;
  } catch { return false; }
};

export const takeOpenPurchase = () => {
  try {
    const id = sessionStorage.getItem(OPEN_PURCHASE_KEY) || '';
    sessionStorage.removeItem(OPEN_PURCHASE_KEY);
    return id;
  } catch { return ''; }
};
