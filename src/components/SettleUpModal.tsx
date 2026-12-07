import { useState, type FormEvent } from "react";
import { METHODS } from "../lib/constants";
import { todayISO } from "../lib/dates";
import { round2, type FriendSummary } from "../lib/splits";
import { useLedger } from "../state/ledger";
import { useMoney } from "../state/prefs";
import { Button, Field, Modal } from "./ui";

/** Record money a friend paid back. It lands in an account but is never counted as income. */
export function SettleUpModal({ friend, onClose }: { friend: FriendSummary; onClose(): void }) {
  const { addSettlement } = useLedger();
  const { money } = useMoney();
  const [amount, setAmount] = useState(String(round2(Math.max(friend.balance, 0))));
  const [account, setAccount] = useState<string>("UPI");
  const [date, setDate] = useState(todayISO());
  const [error, setError] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = round2(Number(amount));
    if (!(value > 0)) return setError("Enter an amount greater than zero.");
    if (value > round2(friend.balance) + 0.004) return setError(`${friend.name} only owes ${money(friend.balance)}.`);
    if (!date) return setError("Pick a date.");
    onClose();
    void addSettlement({ friend: friend.name, amount: value, account, date });
  };

  return (
    <Modal
      title={`Settle up with ${friend.name}`}
      onClose={onClose}
      width={440}
      footer={
        <>
          <span className="spacer" />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="settle-form">
            Record payment
          </Button>
        </>
      }
    >
      <form id="settle-form" className="form" onSubmit={submit} noValidate>
        <p className="muted">
          {friend.name} owes you <strong className="mono">{money(friend.balance)}</strong>. Part payments are fine; the oldest shares are cleared first.
        </p>
        <div className="row-2">
          <Field label="Amount paid">
            <input
              className="input input-mono"
              data-autofocus
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setError("");
              }}
            />
          </Field>
          <Field label="Date">
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <Field label="Received in" hint="Added to this account’s balance. It isn’t counted as income.">
          <select className="input" value={account} onChange={(e) => setAccount(e.target.value)}>
            {METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </Field>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
