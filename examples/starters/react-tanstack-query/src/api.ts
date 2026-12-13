// A mock server that lives in the page. Replace each function with a fetch call to use a real API.
export interface Account {
  id: number;
  company: string;
  arr: number;
  owner: string;
}

let database: Account[] = [
  { id: 1, company: 'Northstar', arr: 184000, owner: 'Ana' },
  { id: 2, company: 'Harbour', arr: 64000, owner: 'Ben' },
  { id: 3, company: 'Linden', arr: 97500, owner: 'Ana' },
  { id: 4, company: 'Marlow', arr: 41200, owner: 'Cy' },
  { id: 5, company: 'Quayside', arr: 152300, owner: 'Ben' },
];

const latency = () => new Promise((resolve) => setTimeout(resolve, 300));

export async function fetchAccounts(): Promise<Account[]> {
  await latency();
  return database.map((a) => ({ ...a }));
}

/** Refuses an ARR below zero, so the page shows a failed save rolling back. */
export async function saveAccount(id: number, patch: Partial<Account>): Promise<Account> {
  await latency();
  if (patch.arr !== undefined && patch.arr < 0) throw new Error('ARR cannot be negative.');
  database = database.map((a) => (a.id === id ? { ...a, ...patch } : a));
  return database.find((a) => a.id === id)!;
}
