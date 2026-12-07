import type { Friend, LedgerData, Loan, Settlement, Split, SplitInput } from "./types";

/**
 * Money friends owe you. Two things create a debt: a split (a friend's share of an expense you
 * paid) and a loan (cash you lent). Repayments (settlements) are applied to a friend's debts
 * oldest first, so whether one is open, partly paid or cleared is always computed, never stored,
 * and cannot drift.
 */

export type SplitData = Pick<LedgerData, "friends" | "splits" | "settlements" | "loans">;

export const friendKey = (name: string): string => name.trim().toLowerCase();

const cents = (n: number): number => Math.round(n * 100);
const fromCents = (c: number): number => c / 100;
export const round2 = (n: number): number => Math.round(n * 100) / 100;

export type DebtStatus = "open" | "partial" | "cleared";

export interface DebtState {
  /** Part of this debt already paid back. */
  settled: number;
  remaining: number;
  status: DebtStatus;
}

export type SplitState = Split & DebtState;
export type LoanState = Loan & DebtState;

/** Applies `repaid` to `items` oldest first (input order breaks ties on the same date). */
export function allocate<T extends { amount: number; date: string }>(items: T[], repaid: number): (T & DebtState)[] {
  let left = Math.max(0, cents(repaid));
  const ordered = items
    .map((s, i) => ({ s, i }))
    .sort((a, b) => (a.s.date < b.s.date ? -1 : a.s.date > b.s.date ? 1 : a.i - b.i));
  return ordered.map(({ s }) => {
    const owed = cents(s.amount);
    const take = Math.min(owed, left);
    left -= take;
    const remaining = owed - take;
    const status: DebtStatus = remaining === 0 ? "cleared" : take > 0 ? "partial" : "open";
    return { ...s, settled: fromCents(take), remaining: fromCents(remaining), status };
  });
}

export interface FriendSummary {
  key: string;
  name: string;
  /** Id in the saved names list, or null if the name only appears in old splits or loans. */
  id: string | null;
  /** Sum of this friend's debts: shares of expenses plus loans. */
  total: number;
  repaid: number;
  /** total - repaid. Positive means they owe you; negative means they overpaid. */
  balance: number;
  /** Oldest first. */
  splits: SplitState[];
  /** Oldest first. */
  loans: LoanState[];
  /** Newest first. */
  settlements: Settlement[];
}

/** True while the friend still owes money. */
export const isOwing = (s: Pick<FriendSummary, "balance">): boolean => s.balance > 0.004;

export function friendSummaries(d: SplitData): FriendSummary[] {
  interface Entry {
    name: string;
    id: string | null;
    splits: Split[];
    loans: Loan[];
    settlements: Settlement[];
  }
  const byKey = new Map<string, Entry>();
  const slot = (name: string): Entry | null => {
    const key = friendKey(name);
    if (!key) return null;
    let e = byKey.get(key);
    if (!e) {
      e = { name: name.trim(), id: null, splits: [], loans: [], settlements: [] };
      byKey.set(key, e);
    }
    return e;
  };
  for (const f of d.friends) {
    const e = slot(f.name);
    if (e) {
      e.name = f.name.trim();
      e.id = f.id;
    }
  }
  for (const s of d.splits) slot(s.friend)?.splits.push(s);
  for (const l of d.loans) slot(l.friend)?.loans.push(l);
  for (const s of d.settlements) slot(s.friend)?.settlements.push(s);

  return [...byKey.entries()].map(([key, e]) => {
    const total =
      e.splits.reduce((sum, s) => sum + cents(s.amount), 0) + e.loans.reduce((sum, l) => sum + cents(l.amount), 0);
    const repaid = e.settlements.reduce((sum, s) => sum + cents(s.amount), 0);

    // Splits and loans share one queue, so a payment clears whichever is oldest.
    type Debt = ({ kind: "split" } & Split) | ({ kind: "loan" } & Loan);
    const debts: Debt[] = [
      ...e.splits.map((s) => ({ ...s, kind: "split" as const })),
      ...e.loans.map((l) => ({ ...l, kind: "loan" as const })),
    ];
    const allocated = allocate(debts, fromCents(repaid));
    const splits: SplitState[] = [];
    const loans: LoanState[] = [];
    for (const a of allocated) {
      const { kind, ...rest } = a;
      if (kind === "split") splits.push(rest as SplitState);
      else loans.push(rest as LoanState);
    }

    return {
      key,
      name: e.name,
      id: e.id,
      total: fromCents(total),
      repaid: fromCents(repaid),
      balance: fromCents(total - repaid),
      splits,
      loans,
      settlements: [...e.settlements].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
    };
  });
}

/** Per-transaction view of the splits, with their live status. */
export function splitsByTransaction(summaries: FriendSummary[]): Map<string, SplitState[]> {
  const map = new Map<string, SplitState[]>();
  for (const f of summaries) {
    for (const s of f.splits) {
      const list = map.get(s.transactionId);
      if (list) list.push(s);
      else map.set(s.transactionId, [s]);
    }
  }
  for (const list of map.values()) list.sort((a, b) => a.friend.localeCompare(b.friend));
  return map;
}

/** Live status of every loan, keyed by loan id. */
export function loansById(summaries: FriendSummary[]): Map<string, LoanState> {
  const map = new Map<string, LoanState>();
  for (const f of summaries) for (const l of f.loans) map.set(l.id, l);
  return map;
}

export interface SplitBadge {
  friends: number;
  /** Still owed across all friends on this transaction. */
  owed: number;
  cleared: boolean;
}

export function splitBadge(states: DebtState[]): SplitBadge {
  const owed = states.reduce((sum, s) => sum + cents(s.remaining), 0);
  return { friends: states.length, owed: fromCents(owed), cleared: owed === 0 };
}

/** Saved name for `name` if one exists (so "rahul" and "Rahul" are the same person). */
export function canonicalName(name: string, friends: Friend[]): string {
  const key = friendKey(name);
  return friends.find((f) => friendKey(f.name) === key)?.name.trim() ?? name.trim();
}

/** Names in `inputs` that are not in the saved list yet, one entry per person. */
export function missingNames(friends: Friend[], inputs: { friend: string }[]): string[] {
  const known = new Set(friends.map((f) => friendKey(f.name)));
  const out = new Map<string, string>();
  for (const i of inputs) {
    const key = friendKey(i.friend);
    if (key && !known.has(key) && !out.has(key)) out.set(key, i.friend.trim());
  }
  return [...out.values()];
}

/** First affected friend whose total owed would drop below what they have already paid back. */
function firstOverpaid(
  settlements: Settlement[],
  totals: Map<string, number>,
  affected: Set<string>,
): { name: string; repaid: number } | null {
  const repaid = new Map<string, { name: string; cents: number }>();
  for (const s of settlements) {
    const key = friendKey(s.friend);
    const e = repaid.get(key) ?? { name: s.friend.trim(), cents: 0 };
    e.cents += cents(s.amount);
    repaid.set(key, e);
  }
  for (const key of affected) {
    const paid = repaid.get(key);
    if (paid && (totals.get(key) ?? 0) < paid.cents) return { name: paid.name, repaid: fromCents(paid.cents) };
  }
  return null;
}

/**
 * Changing or removing a transaction's splits must not leave a friend with less owed in total
 * than they have already paid back. Returns the first friend that would end up overpaid.
 */
export function findOverpaid(
  d: SplitData,
  transactionId: string | null,
  next: SplitInput[],
): { name: string; repaid: number } | null {
  const affected = new Set<string>();
  const totals = new Map<string, number>();
  const add = (key: string, c: number) => totals.set(key, (totals.get(key) ?? 0) + c);

  for (const s of d.splits) {
    const key = friendKey(s.friend);
    if (s.transactionId === transactionId) affected.add(key);
    else add(key, cents(s.amount));
  }
  for (const l of d.loans) add(friendKey(l.friend), cents(l.amount));
  for (const n of next) {
    const key = friendKey(n.friend);
    affected.add(key);
    add(key, cents(n.amount));
  }
  return firstOverpaid(d.settlements, totals, affected);
}

/**
 * Same guard for loans: editing or deleting one must keep every friend's total owed at or above
 * what they have paid back. `next` is the loan as it would be saved, or null when deleting.
 */
export function findOverpaidLoan(
  d: SplitData,
  loanId: string | null,
  next: { friend: string; amount: number } | null,
): { name: string; repaid: number } | null {
  const affected = new Set<string>();
  const totals = new Map<string, number>();
  const add = (key: string, c: number) => totals.set(key, (totals.get(key) ?? 0) + c);

  for (const s of d.splits) add(friendKey(s.friend), cents(s.amount));
  for (const l of d.loans) {
    const key = friendKey(l.friend);
    if (l.id === loanId) affected.add(key);
    else add(key, cents(l.amount));
  }
  if (next) {
    const key = friendKey(next.friend);
    affected.add(key);
    add(key, cents(next.amount));
  }
  return firstOverpaid(d.settlements, totals, affected);
}
