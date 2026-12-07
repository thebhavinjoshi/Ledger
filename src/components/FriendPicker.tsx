import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { friendKey, isOwing } from "../lib/splits";
import { cx } from "../lib/cx";
import { useLedger } from "../state/ledger";
import { useMoney } from "../state/prefs";

interface Props {
  value: string;
  onChange(name: string): void;
  /** Keys (see `friendKey`) of friends already used on other rows. */
  taken: Set<string>;
  autoFocus?: boolean;
  label: string;
}

/**
 * A searchable list of saved friends. Typing filters it, and a new name can be added on the fly
 * (it is only remembered once the transaction is saved). The × removes a saved name, but is
 * locked while that friend still owes money.
 */
export function FriendPicker({ value, onChange, taken, autoFocus, label }: Props) {
  const { summaries, deleteFriend } = useLedger();
  const { money } = useMoney();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();

  const query = typed ? friendKey(value) : "";
  const saved = useMemo(
    () =>
      summaries
        .filter((s) => s.id !== null && !taken.has(s.key) && s.key.includes(query))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [summaries, taken, query],
  );
  const trimmed = value.trim();
  const exists = summaries.some((s) => s.key === friendKey(trimmed) && s.id !== null);
  const duplicate = taken.has(friendKey(trimmed));
  const canAdd = typed && trimmed.length > 0 && !exists && !duplicate;

  const close = () => {
    setOpen(false);
    setTyped(false);
  };

  const pick = (name: string) => {
    onChange(name);
    close();
  };

  const move = (dir: 1 | -1) => {
    const items = [...(root.current?.querySelectorAll<HTMLElement>("[data-fp-option]") ?? [])];
    const input = root.current?.querySelector<HTMLElement>("input");
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = at + dir;
    if (next < 0) input?.focus();
    else items[Math.min(next, items.length - 1)]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      e.preventDefault();
      close();
      root.current?.querySelector<HTMLElement>("input")?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      move(1);
    } else if (e.key === "ArrowUp" && open) {
      e.preventDefault();
      move(-1);
    } else if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && open) {
      // Enter inside the box picks a name instead of submitting the whole form.
      e.preventDefault();
      if (canAdd) pick(trimmed);
      else if (saved.length === 1 && saved[0]) pick(saved[0].name);
      else close();
    }
  };

  const showList = open && (saved.length > 0 || canAdd || (typed && duplicate));

  return (
    <div
      ref={root}
      className="fp"
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close();
      }}
    >
      <input
        className="input"
        role="combobox"
        aria-label={label}
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        data-autofocus={autoFocus ? "" : undefined}
        placeholder="Search or add a friend"
        maxLength={40}
        value={value}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value);
          setTyped(true);
          setOpen(true);
        }}
      />
      {showList && (
        <ul className="fp-list" id={listId} role="listbox" aria-label={`${label} suggestions`}>
          {saved.map((s) => {
            const locked = isOwing(s);
            return (
              <li key={s.key} className="fp-item" role="presentation">
                <button type="button" role="option" aria-selected={friendKey(value) === s.key} data-fp-option className="fp-option" onClick={() => pick(s.name)}>
                  <span className="fp-name">{s.name}</span>
                  {locked && <span className="fp-sub">owes {money(s.balance)}</span>}
                </button>
                <button
                  type="button"
                  data-fp-option
                  className={cx("fp-del", locked && "locked")}
                  aria-label={locked ? `${s.name} still owes money. Settle up first.` : `Remove ${s.name} from saved names`}
                  aria-disabled={locked}
                  title={locked ? "Settle up first" : `Remove ${s.name}`}
                  onClick={() => {
                    if (!locked && s.id) void deleteFriend(s.id);
                  }}
                >
                  <X size={14} aria-hidden />
                </button>
              </li>
            );
          })}
          {canAdd && (
            <li role="presentation">
              <button type="button" role="option" aria-selected={false} data-fp-option className="fp-option fp-add" onClick={() => pick(trimmed)}>
                <Plus size={14} aria-hidden />
                <span className="fp-name">Add “{trimmed}”</span>
              </button>
            </li>
          )}
          {typed && duplicate && <li className="fp-note">Already on this expense.</li>}
        </ul>
      )}
    </div>
  );
}
