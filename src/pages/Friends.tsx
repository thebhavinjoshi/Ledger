import { useMemo, useState } from "react";
import { ArrowDownLeft, Check, ChevronDown, HandCoins, Plus, Receipt, Search, Trash2, Users, X } from "lucide-react";
import type { PageProps } from "../components/Shell";
import { SettleUpModal } from "../components/SettleUpModal";
import { Button, Card, EmptyState, IconButton, PageHeader, ProgressBar } from "../components/ui";
import { PALETTE } from "../lib/constants";
import { cx } from "../lib/cx";
import { formatShortDay } from "../lib/format";
import { isOwing, type DebtState, type FriendSummary } from "../lib/splits";
import { useLedger } from "../state/ledger";
import { useMoney } from "../state/prefs";

const initials = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase();
};

const colorFor = (name: string): string => {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length] ?? "#8f98a3";
};

export default function Friends({ onAdd, onOpen, onOpenLoan }: PageProps) {
  const { summaries } = useLedger();
  const { money } = useMoney();
  const [query, setQuery] = useState("");
  const [settling, setSettling] = useState<string | null>(null);

  // Saved names, plus anyone who still appears in a split or loan after their name was removed.
  const people = useMemo(
    () =>
      summaries
        .filter((s) => s.id !== null || s.total > 0 || s.repaid > 0)
        .sort((a, b) => Number(isOwing(b)) - Number(isOwing(a)) || b.balance - a.balance || a.name.localeCompare(b.name)),
    [summaries],
  );
  const owed = useMemo(() => people.filter(isOwing).reduce((sum, p) => sum + p.balance, 0), [people]);
  const owingCount = useMemo(() => people.filter(isOwing).length, [people]);
  const repaid = useMemo(() => people.reduce((sum, p) => sum + p.repaid, 0), [people]);

  const q = query.trim().toLowerCase();
  const shown = q ? people.filter((p) => p.key.includes(q)) : people;
  const settleTarget = settling ? summaries.find((s) => s.key === settling) : undefined;

  return (
    <div className="page">
      <PageHeader
        eyebrow="People"
        title="Friends"
        subtitle="Who owes you, and what has been paid back."
        actions={
          <Button variant="primary" icon={<Plus size={16} />} onClick={onAdd}>
            Add transaction
          </Button>
        }
      />

      <div className="stats stats-3">
        <div className="card stat">
          <div className="stat-top">
            <span className="stat-label">Owed to you</span>
            <span className="stat-icon warn">
              <HandCoins size={16} />
            </span>
          </div>
          <div className="stat-value mono">{money(owed)}</div>
          <div className="stat-sub">{owed > 0 ? "Still to come back" : "Nothing outstanding"}</div>
        </div>
        <div className="card stat">
          <div className="stat-top">
            <span className="stat-label">Friends owing</span>
            <span className="stat-icon info">
              <Users size={16} />
            </span>
          </div>
          <div className="stat-value mono">{owingCount}</div>
          <div className="stat-sub">{people.length} saved or in history</div>
        </div>
        <div className="card stat">
          <div className="stat-top">
            <span className="stat-label">Repaid so far</span>
            <span className="stat-icon good">
              <Check size={16} />
            </span>
          </div>
          <div className="stat-value mono">{money(repaid)}</div>
          <div className="stat-sub">Not counted as income</div>
        </div>
      </div>

      {people.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Users size={22} />}
            title="Nobody owes you yet"
            text="Turn on “Split with friends” when you add an expense, or choose Lend to record money you lent."
            action={
              <Button variant="primary" icon={<Plus size={16} />} onClick={onAdd}>
                Add transaction
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          {people.length > 6 && (
            <div className="search">
              <Search size={16} aria-hidden />
              <input className="input" type="search" aria-label="Search friends" placeholder="Search friends" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
          )}
          {shown.length === 0 ? (
            <Card>
              <EmptyState title="No friend matches that name" />
            </Card>
          ) : (
            <div className="friend-list">
              {shown.map((p) => (
                <FriendCard key={p.key} p={p} onSettle={() => setSettling(p.key)} onOpenTx={onOpen} onOpenLoan={onOpenLoan} />
              ))}
            </div>
          )}
        </>
      )}

      {settleTarget && isOwing(settleTarget) && <SettleUpModal friend={settleTarget} onClose={() => setSettling(null)} />}
    </div>
  );
}

function FriendCard({
  p,
  onSettle,
  onOpenTx,
  onOpenLoan,
}: {
  p: FriendSummary;
  onSettle(): void;
  onOpenTx: PageProps["onOpen"];
  onOpenLoan: PageProps["onOpenLoan"];
}) {
  const { data, deleteFriend, deleteSettlement } = useLedger();
  const { money } = useMoney();
  const [open, setOpen] = useState(false);
  const [armed, setArmed] = useState<string | null>(null);
  const owing = isOwing(p);
  const color = colorFor(p.name);
  const pct = p.total > 0 ? (p.repaid / p.total) * 100 : 100;

  const entries = [
    ...p.splits.map((s) => ({ kind: "split" as const, id: s.id, date: s.date, s })),
    ...p.loans.map((l) => ({ kind: "loan" as const, id: l.id, date: l.date, l })),
    ...p.settlements.map((s) => ({ kind: "payment" as const, id: s.id, date: s.date, s })),
  ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const chip = (st: DebtState) =>
    st.status === "cleared" ? (
      <span className="chip good">
        <Check size={12} aria-hidden /> Cleared
      </span>
    ) : (
      <span className="chip warn">{money(st.remaining)} left</span>
    );

  return (
    <Card className="friend-card">
      <div className="friend-top">
        <span className="avatar" style={{ color, background: `${color}26` }} aria-hidden>
          {initials(p.name)}
        </span>
        <div className="friend-id">
          <h2 className="friend-name">{p.name}</h2>
          <p className={cx("friend-status", owing ? "owing" : "clear")}>
            {owing ? `Owes you ${money(p.balance)}` : p.balance < -0.004 ? `Paid ${money(-p.balance)} extra` : p.total > 0 ? "All settled up" : "Nothing owed"}
          </p>
        </div>
        {p.id !== null && (
          <IconButton
            label={owing ? "Settle up first" : `Remove ${p.name} from saved names`}
            className={cx("friend-remove", owing && "locked")}
            aria-disabled={owing}
            onClick={() => {
              if (!owing && p.id) void deleteFriend(p.id);
            }}
          >
            <X size={16} />
          </IconButton>
        )}
      </div>

      {p.total > 0 && (
        <div className="friend-progress">
          <ProgressBar pct={pct} color="var(--accent)" label={`${p.name} repaid`} />
          <div className="friend-foot">
            <p className="friend-figures mono">
              {money(p.repaid)} of {money(p.total)} repaid
            </p>
            {owing && (
              <Button variant="primary" size="sm" onClick={onSettle}>
                Settle up
              </Button>
            )}
          </div>
        </div>
      )}

      {entries.length > 0 && (
        <>
          <button type="button" className="history-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            History ({entries.length})
            <ChevronDown size={14} aria-hidden className={cx("chev", open && "open")} />
          </button>
          {open && (
            <ul className="history">
              {entries.map((e) => {
                if (e.kind === "payment") {
                  return (
                    <li key={e.id} className="history-row">
                      <span className="history-icon good">
                        <ArrowDownLeft size={15} aria-hidden />
                      </span>
                      <span className="history-main">
                        <span className="history-title">Paid you back</span>
                        <span className="history-sub">
                          {formatShortDay(e.s.date)} · into {e.s.account || "account"}
                        </span>
                      </span>
                      <span className="history-amt mono pos">+{money(e.s.amount)}</span>
                      <button
                        type="button"
                        className={cx("undo-btn", armed === e.id && "armed")}
                        aria-label="Delete this repayment"
                        title="Delete this repayment"
                        onClick={() => {
                          if (armed === e.id) {
                            setArmed(null);
                            void deleteSettlement(e.id);
                          } else setArmed(e.id);
                        }}
                        onBlur={() => setArmed((a) => (a === e.id ? null : a))}
                      >
                        {armed === e.id ? "Confirm" : <Trash2 size={14} aria-hidden />}
                      </button>
                    </li>
                  );
                }
                if (e.kind === "loan") {
                  return (
                    <li key={e.id} className="history-row">
                      <button type="button" className="history-btn" onClick={() => onOpenLoan(e.l)}>
                        <span className="history-icon warn">
                          <HandCoins size={15} aria-hidden />
                        </span>
                        <span className="history-main">
                          <span className="history-title">{e.l.note || "Loan"}</span>
                          <span className="history-sub">
                            {formatShortDay(e.l.date)} · from {e.l.account || "account"}
                          </span>
                        </span>
                        <span className="history-amt mono">{money(e.l.amount)}</span>
                        {chip(e.l)}
                      </button>
                    </li>
                  );
                }
                const tx = data.transactions.find((t) => t.id === e.s.transactionId);
                const body = (
                  <>
                    <span className="history-icon info">
                      <Receipt size={15} aria-hidden />
                    </span>
                    <span className="history-main">
                      <span className="history-title">{tx ? tx.note || tx.category || "Expense" : "Expense"}</span>
                      <span className="history-sub">Split · {formatShortDay(e.s.date)}</span>
                    </span>
                    <span className="history-amt mono">{money(e.s.amount)}</span>
                    {chip(e.s)}
                  </>
                );
                return (
                  <li key={e.id} className="history-row">
                    {tx ? (
                      <button type="button" className="history-btn" onClick={() => onOpenTx(tx)}>
                        {body}
                      </button>
                    ) : (
                      <div className="history-btn static">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}
