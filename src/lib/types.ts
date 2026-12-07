export type TxType = "income" | "expense" | "transfer";

export interface Transaction {
  id: string;
  type: TxType;
  amount: number;
  category: string;
  note: string;
  description: string;
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  /** Payment method / account: UPI, Cash, Card, Netbanking, Bank or "Other: <text>". */
  method: string;
  /** Transfers only: source account. */
  from: string;
  /** Transfers only: destination account. */
  to: string;
}

export type NewTransaction = Omit<Transaction, "id">;

export interface Budget {
  category: string;
  /** Monthly limit. */
  limit: number;
}

export interface Goal {
  id: string;
  name: string;
  target: number;
  saved: number;
  color: string;
  /** YYYY-MM-DD or empty. */
  deadline: string;
}

/** A person you pay for. Names are kept as a saved list for quick picking. */
export interface Friend {
  id: string;
  name: string;
}

/** A friend's share of an expense you paid. How much of it is repaid is computed, not stored. */
export interface Split {
  id: string;
  transactionId: string;
  friend: string;
  amount: number;
  /** Date of the expense, YYYY-MM-DD. Repayments clear the oldest shares first. */
  date: string;
}

export interface SplitInput {
  friend: string;
  amount: number;
}

/** Money a friend paid back into one of your accounts. Not income. */
export interface Settlement {
  id: string;
  friend: string;
  amount: number;
  /** Account it landed in (UPI, Cash, Card, Netbanking, Bank or Other). */
  account: string;
  date: string;
}

/** Money you lent to a friend. It left one of your accounts but is not spending. */
export interface Loan {
  id: string;
  friend: string;
  amount: number;
  /** Account the money left (UPI, Cash, Card, Netbanking, Bank or Other). */
  account: string;
  date: string;
  note: string;
}

export interface LedgerData {
  transactions: Transaction[];
  budgets: Budget[];
  goals: Goal[];
  friends: Friend[];
  splits: Split[];
  settlements: Settlement[];
  loans: Loan[];
}

export type ThemeMode = "dark" | "light" | "system";

export type PageId = "dashboard" | "transactions" | "friends" | "budgets" | "analytics" | "goals" | "settings";
