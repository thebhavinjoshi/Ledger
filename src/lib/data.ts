import type { Budget, Friend, Goal, LedgerData, Loan, Settlement, Split, Transaction } from "./types";

/**
 * Everything the UI needs from a backend. The Google Sheets implementation
 * lives in `sheets.ts`. A future
 * mobile app can reuse `sheets.ts` as-is.
 */
export interface DataSource {
  load(): Promise<LedgerData>;
  addTransaction(t: Transaction): Promise<void>;
  updateTransaction(t: Transaction): Promise<void>;
  deleteTransaction(id: string): Promise<void>;
  /** `previousCategory` is passed when a budget is renamed. */
  saveBudget(b: Budget, previousCategory?: string): Promise<void>;
  deleteBudget(category: string): Promise<void>;
  addGoal(g: Goal): Promise<void>;
  updateGoal(g: Goal): Promise<void>;
  deleteGoal(id: string): Promise<void>;
  addFriend(f: Friend): Promise<void>;
  deleteFriend(id: string): Promise<void>;
  addSplits(splits: Split[]): Promise<void>;
  deleteSplits(ids: string[]): Promise<void>;
  addSettlement(s: Settlement): Promise<void>;
  deleteSettlement(id: string): Promise<void>;
  addLoan(l: Loan): Promise<void>;
  updateLoan(l: Loan): Promise<void>;
  deleteLoan(id: string): Promise<void>;
}

export const newId = (): string => crypto.randomUUID().replace(/-/g, "").slice(0, 12);
