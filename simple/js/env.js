// Where this copy of the app is running decides which data it uses.
//
// SIDE: the copy published at /simple/, next to the current app. It is NOT a demo: it uses the same
// names for its storage as the real app, so in one browser both open the same budget.
// TRIAL: a copy run on this computer for development. It opens straight into sample data, can't sync,
// and uses different storage names, so it can't read, change or erase a real budget.
const { hostname = '', pathname = '' } = globalThis.location || {};
export const SIDE = pathname.includes('/simple/');
export const TRIAL = !SIDE && ['localhost', '127.0.0.1'].includes(hostname);

// Prefix for localStorage keys, and the IndexedDB name. The real app's names must never change.
export const LS = TRIAL ? 'ob-trial.' : 'ob.';
export const DB_NAME = TRIAL ? 'our-budget-trial' : 'our-budget';
