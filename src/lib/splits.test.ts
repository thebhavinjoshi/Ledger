import { describe, expect, it } from "vitest";
import {
  allocate,
  canonicalName,
  findOverpaid,
  findOverpaidLoan,
  friendSummaries,
  isOwing,
  loansById,
  missingNames,
  splitBadge,
  splitsByTransaction,
  type SplitData,
} from "./splits";
import type { Loan, Settlement, Split } from "./types";

let n = 0;
const split = (p: Partial<Split>): Split => ({ id: `s${++n}`, transactionId: "t1", friend: "Rahul", amount: 100, date: "2026-11-01", ...p });
const loan = (p: Partial<Loan>): Loan => ({ id: `l${++n}`, friend: "Rahul", amount: 100, account: "UPI", date: "2026-11-01", note: "", ...p });
const paid = (p: Partial<Settlement>): Settlement => ({ id: `p${++n}`, friend: "Rahul", amount: 50, account: "UPI", date: "2026-11-10", ...p });
const data = (p: Partial<SplitData>): SplitData => ({ friends: [], splits: [], settlements: [], loans: [], ...p });

describe("allocate", () => {
  const items = [split({ amount: 100, date: "2026-11-03" }), split({ amount: 50, date: "2026-11-01" })];

  it("pays the oldest share first", () => {
    const [oldest, newest] = allocate(items, 60);
    expect(oldest).toMatchObject({ amount: 50, settled: 50, remaining: 0, status: "cleared" });
    expect(newest).toMatchObject({ amount: 100, settled: 10, remaining: 90, status: "partial" });
  });

  it("leaves everything open when nothing is paid", () => {
    expect(allocate(items, 0).every((s) => s.status === "open" && s.remaining === s.amount)).toBe(true);
  });

  it("clears everything when paid in full", () => {
    expect(allocate(items, 150).every((s) => s.status === "cleared")).toBe(true);
  });

  it("does not drift on awkward decimals", () => {
    const parts = [split({ amount: 33.33 }), split({ amount: 33.33 }), split({ amount: 33.34 })];
    expect(allocate(parts, 100).every((s) => s.status === "cleared")).toBe(true);
  });
});

describe("friendSummaries", () => {
  it("adds up splits, loans and repayments per friend, ignoring name case", () => {
    const [rahul, ...rest] = friendSummaries(
      data({
        friends: [{ id: "f1", name: "Rahul" }],
        splits: [split({ amount: 200 }), split({ friend: "rahul", amount: 100 })],
        loans: [loan({ friend: " RAHUL ", amount: 500 })],
        settlements: [paid({ amount: 300 })],
      }),
    );
    expect(rest).toHaveLength(0);
    expect(rahul).toMatchObject({ id: "f1", total: 800, repaid: 300, balance: 500 });
    expect(isOwing(rahul!)).toBe(true);
  });

  it("clears a friend who has paid everything, including installments", () => {
    const [f] = friendSummaries(
      data({
        loans: [loan({ amount: 5000 })],
        settlements: [paid({ amount: 1000, date: "2026-11-01" }), paid({ amount: 2000, date: "2026-11-15" }), paid({ amount: 2000, date: "2026-11-30" })],
      }),
    );
    expect(f).toMatchObject({ balance: 0, repaid: 5000 });
    expect(isOwing(f!)).toBe(false);
    expect(f!.loans[0]).toMatchObject({ status: "cleared", remaining: 0 });
    expect(f!.settlements.map((s) => s.date)).toEqual(["2026-11-30", "2026-11-15", "2026-11-01"]);
  });

  it("shares one queue between splits and loans, oldest first", () => {
    const [f] = friendSummaries(
      data({
        loans: [loan({ id: "L", amount: 100, date: "2026-10-01" })],
        splits: [split({ id: "S", amount: 100, date: "2026-11-01" })],
        settlements: [paid({ amount: 100 })],
      }),
    );
    expect(f!.loans[0]).toMatchObject({ status: "cleared" });
    expect(f!.splits[0]).toMatchObject({ status: "open", remaining: 100 });
  });

  it("keeps people who only appear in history (name removed from the saved list)", () => {
    const [f] = friendSummaries(data({ splits: [split({ friend: "Old Pal" })] }));
    expect(f).toMatchObject({ name: "Old Pal", id: null });
  });

  it("splitsByTransaction and loansById expose live status", () => {
    const summaries = friendSummaries(
      data({
        splits: [split({ transactionId: "a", friend: "Zed", amount: 10 }), split({ transactionId: "a", friend: "Amy", amount: 20 })],
        loans: [loan({ id: "L1", friend: "Amy", amount: 30 })],
        settlements: [paid({ friend: "Amy", amount: 20 })],
      }),
    );
    const byTx = splitsByTransaction(summaries).get("a")!;
    expect(byTx.map((s) => s.friend)).toEqual(["Amy", "Zed"]);
    expect(byTx[0]).toMatchObject({ status: "cleared" });
    expect(loansById(summaries).get("L1")).toMatchObject({ status: "open", remaining: 30 });
  });
});

describe("splitBadge", () => {
  it("reports what is still owed and whether the transaction is settled", () => {
    const [open, done] = allocate([split({ amount: 100 }), split({ amount: 50, date: "2026-10-01" })], 50);
    expect(splitBadge([open!, done!])).toMatchObject({ friends: 2, owed: 100, cleared: false });
    expect(splitBadge(allocate([split({ amount: 10 })], 10))).toMatchObject({ owed: 0, cleared: true });
  });
});

describe("names", () => {
  const friends = [{ id: "1", name: "Rahul" }];
  it("matches saved names regardless of case", () => {
    expect(canonicalName(" rahul ", friends)).toBe("Rahul");
    expect(canonicalName("Priya ", friends)).toBe("Priya");
  });
  it("lists each unknown name once", () => {
    expect(missingNames(friends, [{ friend: "rahul" }, { friend: "Priya" }, { friend: " priya " }, { friend: "" }])).toEqual(["Priya"]);
  });
});

describe("overpayment guards", () => {
  const base = data({
    splits: [split({ transactionId: "t1", amount: 300 }), split({ transactionId: "t2", amount: 100 })],
    loans: [loan({ id: "L1", amount: 200 })],
    settlements: [paid({ amount: 450 })],
  });

  it("allows lowering a split while the friend's total still covers what they paid", () => {
    expect(findOverpaid(base, "t1", [{ friend: "Rahul", amount: 150 }])).toBeNull();
  });

  it("blocks lowering or removing a split below what has been paid back", () => {
    expect(findOverpaid(base, "t1", [{ friend: "Rahul", amount: 100 }])).toEqual({ name: "Rahul", repaid: 450 });
    expect(findOverpaid(base, "t1", [])).toEqual({ name: "Rahul", repaid: 450 });
  });

  it("counts loans towards a friend's total", () => {
    expect(findOverpaid(base, "t2", [])).toBeNull();
  });

  it("blocks deleting a loan that repayments already rely on, but not an uncovered one", () => {
    expect(findOverpaidLoan(base, "L1", null)).toEqual({ name: "Rahul", repaid: 450 });
    expect(findOverpaidLoan(base, "L1", { friend: "Rahul", amount: 40 })).toEqual({ name: "Rahul", repaid: 450 });
    expect(findOverpaidLoan(base, "L1", { friend: "Rahul", amount: 100 })).toBeNull();
    expect(findOverpaidLoan(base, null, { friend: "Other", amount: 10 })).toBeNull();
  });

  it("catches a loan moved to a different friend", () => {
    expect(findOverpaidLoan(base, "L1", { friend: "Priya", amount: 200 })).toEqual({ name: "Rahul", repaid: 450 });
  });
});
