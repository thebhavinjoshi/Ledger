import { describe, expect, it } from "vitest";
import {
  loanToRow,
  parseSpreadsheetId,
  rowToBudget,
  rowToFriend,
  rowToGoal,
  rowToLoan,
  rowToSettlement,
  rowToSplit,
  rowToTransaction,
  settlementToRow,
  splitToRow,
  transactionToRow,
} from "./sheets";

describe("sheet parsing", () => {
  it("extracts the id from a link or a bare id", () => {
    const id = "1AbC_dEf-1234567890abcdefghij";
    expect(parseSpreadsheetId(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`)).toBe(id);
    expect(parseSpreadsheetId(id)).toBe(id);
    expect(parseSpreadsheetId("hello")).toBeNull();
  });

  it("reads legacy 7-column transaction rows", () => {
    const t = rowToTransaction(["a1", "expense", 120, "Food", "Lunch", "", "2026-11-05"]);
    expect(t).toMatchObject({ id: "a1", type: "expense", amount: 120, method: "", from: "", to: "" });
  });

  it("round-trips a transfer", () => {
    const row = ["t1", "transfer", 50, "Transfer", "", "", "2026-11-05", "", "Bank", "Cash"];
    const t = rowToTransaction(row);
    expect(t?.from).toBe("Bank");
    expect(t && transactionToRow(t)).toEqual(row);
  });

  it("skips blank rows", () => {
    expect(rowToTransaction([])).toBeNull();
    expect(rowToBudget([])).toBeNull();
    expect(rowToGoal([])).toBeNull();
  });
});

describe("friend, split, settlement and loan rows", () => {
  it("round-trips a split", () => {
    const row = splitToRow({ id: "s1", transactionId: "t1", friend: "Rahul", amount: 250.5, date: "2026-11-02" });
    expect(rowToSplit(row)).toEqual({ id: "s1", transactionId: "t1", friend: "Rahul", amount: 250.5, date: "2026-11-02" });
  });

  it("round-trips a settlement and a loan", () => {
    const s = { id: "p1", friend: "Rahul", amount: 100, account: "UPI", date: "2026-11-10" };
    expect(rowToSettlement(settlementToRow(s))).toEqual(s);
    const l = { id: "l1", friend: "Priya", amount: 900, account: "Cash", date: "2026-11-03", note: "Trip advance" };
    expect(rowToLoan(loanToRow(l))).toEqual(l);
  });

  it("skips blank or invalid rows", () => {
    expect(rowToFriend(["f1", ""])).toBeNull();
    expect(rowToFriend(["f1", " Rahul "])).toEqual({ id: "f1", name: "Rahul" });
    expect(rowToSplit(["s", "t", "", 10, "2026-11-01"])).toBeNull();
    expect(rowToSplit(["s", "t", "Rahul", 0, "2026-11-01"])).toBeNull();
    expect(rowToSplit(["s", "t", "Rahul", "abc", "2026-11-01"])).toBeNull();
    expect(rowToSettlement(["p", "Rahul", -5, "UPI", "2026-11-01"])).toBeNull();
    expect(rowToSettlement(["p", "Rahul", 5, "UPI", "not a date"])).toBeNull();
    expect(rowToLoan(["l", "Rahul", 0, "Cash", "2026-11-01", ""])).toBeNull();
  });

  it("reads amounts typed with symbols and commas", () => {
    expect(rowToLoan(["l", "Rahul", "₹1,500", "Cash", "2026-11-01"])?.amount).toBe(1500);
  });
});
