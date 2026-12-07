import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Check, HandCoins, Plus, X } from "lucide-react";
import { buildMethod, categoryOptions, parseMethod, accountOf } from "../lib/calc";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, METHODS, TRANSFER_CATEGORY } from "../lib/constants";
import { todayISO } from "../lib/dates";
import { cx } from "../lib/cx";
import { findOverpaid, findOverpaidLoan, friendKey, round2 } from "../lib/splits";
import type { Loan, NewTransaction, SplitInput, Transaction, TxType } from "../lib/types";
import { useLedger } from "../state/ledger";
import { useMoney } from "../state/prefs";
import { FriendPicker } from "./FriendPicker";
import { Button, ConfirmDeleteButton, Field, Modal, Segmented } from "./ui";

const ACCOUNTS = METHODS.map((m) => m as string);

/** The form covers the three transaction types plus lending money to a friend. */
type Kind = TxType | "lend";

interface FormState {
  type: Kind;
  amount: string;
  date: string;
  category: string;
  note: string;
  description: string;
  method: string;
  other: string;
  from: string;
  to: string;
  /** Lend only. */
  friend: string;
  account: string;
}

function initialForm(t: Transaction | null | undefined, loan: Loan | null | undefined): FormState {
  const m = parseMethod(t?.method ?? "");
  return {
    type: loan ? "lend" : (t?.type ?? "expense"),
    amount: loan ? String(loan.amount) : t ? String(t.amount) : "",
    date: loan?.date ?? t?.date ?? todayISO(),
    category: t && t.type !== "transfer" ? t.category : "",
    note: loan?.note ?? t?.note ?? "",
    description: t?.description ?? "",
    friend: loan?.friend ?? "",
    account: loan ? accountOf(loan.account) : "UPI",
    method: m.choice,
    other: m.other,
    from: t?.type === "transfer" ? accountOf(t.from) : "Bank",
    to: t?.type === "transfer" ? accountOf(t.to) : "Cash",
  };
}

interface SplitRow {
  key: number;
  friend: string;
  amount: string;
}

let rowKey = 0;
const blankRow = (): SplitRow => ({ key: ++rowKey, friend: "", amount: "" });

const NO_FRIENDS = new Set<string>();

const overpaidMessage = (name: string, repaid: number, money: (n: number) => string) =>
  `${name} has already paid back ${money(repaid)}, so their total can't go below that.`;

export function TransactionModal({
  editing,
  editingLoan,
  onClose,
}: {
  editing?: Transaction | null;
  /** Open an existing loan for editing instead of a transaction. */
  editingLoan?: Loan | null;
  onClose(): void;
}) {
  const { data, splitsByTx, addTransaction, updateTransaction, deleteTransaction, addLoan, updateLoan, deleteLoan } = useLedger();
  const { money } = useMoney();
  const [f, setF] = useState<FormState>(() => initialForm(editing, editingLoan));
  const existing = editing ? (splitsByTx.get(editing.id) ?? []) : [];
  const [splitOn, setSplitOn] = useState(existing.length > 0);
  const [rows, setRows] = useState<SplitRow[]>(() =>
    existing.length ? existing.map((s) => ({ key: ++rowKey, friend: s.friend, amount: String(s.amount) })) : [],
  );
  const [error, setError] = useState("");
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));

  const categories = useMemo(
    () =>
      categoryOptions(
        data.transactions.filter((t) => t.type === f.type),
        f.type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES,
      ),
    [data.transactions, f.type],
  );

  const statusOf = (friend: string) => existing.find((s) => friendKey(s.friend) === friendKey(friend));
  const total = Number(f.amount) || 0;
  const friendsTotal = round2(rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0));
  const yourShare = round2(total - friendsTotal);
  const patchRow = (key: number, patch: Partial<SplitRow>) => {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setError("");
  };
  const toggleSplit = (on: boolean) => {
    setSplitOn(on);
    if (on && rows.length === 0) setRows([blankRow()]);
    setError("");
  };

  const changeType = (type: Kind) => {
    setF((s) => {
      const fits = s.type !== "transfer" && s.type !== "lend" && type === s.type;
      return { ...s, type, category: type === "transfer" || type === "lend" || fits ? s.category : "" };
    });
    setError("");
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const amount = Math.round(Number(f.amount) * 100) / 100;
    if (!(amount > 0)) return setError("Enter an amount greater than zero.");
    if (!f.date) return setError("Pick a date.");

    if (f.type === "lend") {
      const friend = f.friend.trim();
      if (!friend) return setError("Choose who you lent the money to.");
      if (editingLoan) {
        const over = findOverpaidLoan(data, editingLoan.id, { friend, amount });
        if (over) return setError(overpaidMessage(over.name, over.repaid, money));
      }
      const loan = { friend, amount, account: f.account, date: f.date, note: f.note.trim() };
      onClose();
      if (editingLoan) void updateLoan({ ...loan, id: editingLoan.id });
      else void addLoan(loan);
      return;
    }

    const transfer = f.type === "transfer";
    if (transfer && f.from === f.to) return setError("Choose two different accounts.");
    if (!transfer && !f.category.trim()) return setError("Choose or type a category.");

    // Friends' shares only apply to expenses you paid.
    const useSplits = f.type === "expense" && splitOn;
    const splits: SplitInput[] = [];
    if (useSplits) {
      const seen = new Set<string>();
      for (const r of rows) {
        const name = r.friend.trim();
        const share = round2(Number(r.amount));
        if (!name || !(share > 0)) return setError("Give every friend a name and an amount, or remove the row.");
        if (seen.has(friendKey(name))) return setError(`${name} is listed twice. Combine them into one row.`);
        seen.add(friendKey(name));
        splits.push({ friend: name, amount: share });
      }
      if (splits.length === 0) return setError("Add at least one friend, or turn off splitting.");
      if (Math.round(friendsTotal * 100) > Math.round(amount * 100)) {
        return setError(`Friends' shares (${money(friendsTotal)}) can't be more than the amount (${money(amount)}).`);
      }
    }
    if (editing) {
      const over = findOverpaid(data, editing.id, splits);
      if (over) return setError(overpaidMessage(over.name, over.repaid, money));
    }

    const base: NewTransaction = {
      type: f.type as TxType,
      amount,
      category: transfer ? TRANSFER_CATEGORY : f.category.trim(),
      note: f.note.trim(),
      description: f.description.trim(),
      date: f.date,
      method: transfer ? "" : buildMethod(f.method, f.other),
      from: transfer ? f.from : "",
      to: transfer ? f.to : "",
    };
    onClose();
    if (editing) void updateTransaction({ ...base, id: editing.id }, splits);
    else void addTransaction(base, splits);
  };

  const transfer = f.type === "transfer";
  const lend = f.type === "lend";
  const typeOptions: { value: Kind; label: string; icon: ReactNode }[] = [
    { value: "expense", label: "Expense", icon: <ArrowUpRight size={15} /> },
    { value: "income", label: "Income", icon: <ArrowDownLeft size={15} /> },
    { value: "transfer", label: "Transfer", icon: <ArrowLeftRight size={15} /> },
    // A saved transaction can't turn into a loan, so Lend is only offered for new entries.
    ...(editing ? [] : [{ value: "lend" as const, label: "Lend", icon: <HandCoins size={15} /> }]),
  ];
  return (
    <Modal
      title={editingLoan ? "Edit loan" : editing ? "Edit transaction" : "Add transaction"}
      onClose={onClose}
      footer={
        <>
          {editingLoan && (
            <ConfirmDeleteButton
              onConfirm={() => {
                const over = findOverpaidLoan(data, editingLoan.id, null);
                if (over) return setError(overpaidMessage(over.name, over.repaid, money));
                onClose();
                void deleteLoan(editingLoan.id);
              }}
            />
          )}
          {editing && (
            <ConfirmDeleteButton
              onConfirm={() => {
                const over = findOverpaid(data, editing.id, []);
                if (over) return setError(overpaidMessage(over.name, over.repaid, money));
                onClose();
                void deleteTransaction(editing.id);
              }}
            />
          )}
          <span className="spacer" />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="tx-form">
            {editing ? "Save changes" : "Add"}
          </Button>
        </>
      }
    >
      <form id="tx-form" className="form" onSubmit={submit} noValidate>
        {!editingLoan && <Segmented<Kind> label="Transaction type" value={f.type} onChange={changeType} className="seg-block" options={typeOptions} />}

        <div className="row-2">
          <Field label="Amount">
            <input
              className="input input-mono"
              data-autofocus
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              placeholder="0"
              value={f.amount}
              onChange={(e) => set("amount", e.target.value)}
            />
          </Field>
          <Field label="Date">
            <input className="input" type="date" value={f.date} onChange={(e) => set("date", e.target.value)} />
          </Field>
        </div>

        {lend ? (
          <div className="row-2">
            <div className="field">
              <span className="field-label">Lent to</span>
              <FriendPicker label="Lent to" value={f.friend} taken={NO_FRIENDS} onChange={(friend) => set("friend", friend)} />
            </div>
            <Field label="Paid from">
              <select className="input" value={f.account} onChange={(e) => set("account", e.target.value)}>
                {ACCOUNTS.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </Field>
          </div>
        ) : transfer ? (
          <div className="row-2">
            <Field label="From">
              <select className="input" value={f.from} onChange={(e) => set("from", e.target.value)}>
                {ACCOUNTS.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </Field>
            <Field label="To">
              <select className="input" value={f.to} onChange={(e) => set("to", e.target.value)}>
                {ACCOUNTS.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </Field>
          </div>
        ) : (
          <>
            <div className="row-2">
              <Field label="Category">
                <input className="input" list="tx-categories" value={f.category} onChange={(e) => set("category", e.target.value)} placeholder="Type or pick" />
                <datalist id="tx-categories">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </Field>
              <Field label="Payment method">
                <select className="input" value={f.method} onChange={(e) => set("method", e.target.value)}>
                  {METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m === "Other" ? "Other (specify)" : m}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {f.method === "Other" && (
              <Field label="Specify method">
                <input className="input" value={f.other} maxLength={40} onChange={(e) => set("other", e.target.value)} placeholder="e.g. Paytm wallet" />
              </Field>
            )}
          </>
        )}

        {f.type === "expense" && (
          <div className="split-box">
            <label className="switch-row">
              <span>
                <span className="switch-title">Split with friends</span>
                <span className="switch-sub">You paid for others. Track what they owe you.</span>
              </span>
              <input type="checkbox" role="switch" className="switch" checked={splitOn} onChange={(e) => toggleSplit(e.target.checked)} />
            </label>

            {splitOn && (
              <>
                <ul className="split-rows">
                  {rows.map((r, i) => {
                    const st = statusOf(r.friend);
                    const taken = new Set(rows.filter((x) => x.key !== r.key).map((x) => friendKey(x.friend)));
                    return (
                      <li key={r.key} className="split-row">
                        <FriendPicker label={`Friend ${i + 1}`} value={r.friend} taken={taken} onChange={(friend) => patchRow(r.key, { friend })} />
                        <input
                          className="input input-mono"
                          aria-label={`Amount for friend ${i + 1}`}
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="any"
                          placeholder="Amount"
                          value={r.amount}
                          onChange={(e) => patchRow(r.key, { amount: e.target.value })}
                        />
                        <button
                          type="button"
                          className="btn-icon"
                          aria-label={`Remove friend ${i + 1}`}
                          title="Remove"
                          onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                        >
                          <X size={16} />
                        </button>
                        {st && (
                          <span className={cx("chip", st.status === "cleared" ? "good" : "warn")}>
                            {st.status === "cleared" ? (
                              <>
                                <Check size={12} aria-hidden /> Cleared
                              </>
                            ) : (
                              `${money(st.remaining)} left`
                            )}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <div className="split-foot">
                  <Button size="sm" icon={<Plus size={14} />} onClick={() => setRows((rs) => [...rs, blankRow()])}>
                    Add friend
                  </Button>
                  <span className={cx("split-summary mono", yourShare < 0 && "over")}>
                    You: {money(yourShare)} · Friends: {money(friendsTotal)}
                  </span>
                </div>
              </>
            )}
          </div>
        )}

        <Field label="Note">
          <input className="input" value={f.note} maxLength={120} onChange={(e) => set("note", e.target.value)} placeholder="What was it for?" />
        </Field>
        {lend ? (
          <p className="field-hint">
            Lending isn’t counted as spending. The money leaves the account above, and comes back when your friend pays you (use Settle up on the Friends page).
          </p>
        ) : (
          <Field label="Description (optional)">
            <textarea className="input textarea" rows={2} value={f.description} maxLength={500} onChange={(e) => set("description", e.target.value)} />
          </Field>
        )}

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
