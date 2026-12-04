import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { ModelOption } from "../../api/useModels";
import { filterModelOptions, groupModelOptions, isFreeModel, modelGroup, modelShortName, stepIndex } from "../../lib/models";

/** Searchable model combobox: trigger button plus an anchored panel with a top search input and grouped listbox. */
export function ModelCombo({ options, value, onChange }: {
  options: ModelOption[]; value: string; onChange(id: string): void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);

  const uid = useId();
  const listId = uid + "-list";
  const optId = (idx: number) => uid + "-opt-" + idx;

  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const all = value && !options.some(o => o.id === value) ? [...options, { id: value, name: value }] : options;
  const current = all.find(o => o.id === value);
  const triggerLabel = current?.name ?? value;

  const filtered = filterModelOptions(all, query);
  const flat: ModelOption[] = [];
  const sections = groupModelOptions(filtered).map(g => ({
    group: g.group,
    items: g.items.map(opt => {
      const idx = flat.length;
      flat.push(opt);
      return { opt, idx };
    }),
  }));

  const safeActive = flat.length === 0 ? -1 : active < 0 ? -1 : Math.min(active, flat.length - 1);
  const activeOpt = safeActive >= 0 ? flat[safeActive] : undefined;

  function openPanel() {
    const initialFlat = groupModelOptions(all).flatMap(g => g.items);
    const curIdx = initialFlat.findIndex(o => o.id === value);
    setQuery("");
    setActive(curIdx >= 0 ? curIdx : initialFlat.length > 0 ? 0 : -1);
    setOpen(true);
  }

  function closePanel(returnFocus: boolean) {
    setOpen(false);
    setQuery("");
    if (returnFocus) triggerRef.current?.focus();
  }

  function pick(id: string) {
    onChange(id);
    closePanel(true);
  }

  function onQueryChange(next: string) {
    setQuery(next);
    const nextFlat = groupModelOptions(filterModelOptions(all, next)).flatMap(g => g.items);
    if (!nextFlat.length) { setActive(-1); return; }
    if (!next.trim()) {
      const curIdx = nextFlat.findIndex(o => o.id === value);
      setActive(curIdx >= 0 ? curIdx : 0);
    } else {
      setActive(0);
    }
  }

  function onTriggerKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (!open && (e.key === "Enter" || e.key === " " || e.key === "ArrowDown")) {
      e.preventDefault();
      openPanel();
    } else if (open && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closePanel(true);
    }
  }

  function onInputKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(stepIndex(flat.length, safeActive, 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(stepIndex(flat.length, safeActive, -1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (activeOpt) pick(activeOpt.id);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closePanel(true);
    }
  }

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open || !activeOpt) return;
    optRefs.current.get(activeOpt.id)?.scrollIntoView?.({ block: "nearest" });
  }, [open, activeOpt?.id, query]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  return (
    <div className="mc" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="mc-trigger"
        title={value}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? closePanel(false) : openPanel())}
        onKeyDown={onTriggerKeyDown}
      >
        <span className="mc-val">{triggerLabel}</span>
      </button>
      {open && (
        <div
          className="mc-pop"
          onKeyDown={e => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              closePanel(true);
            }
          }}
        >
          <input
            ref={inputRef}
            className="inp mc-search"
            type="text"
            placeholder="Model ara…"
            aria-label="Model ara"
            aria-controls={listId}
            aria-activedescendant={safeActive >= 0 ? optId(safeActive) : undefined}
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={e => onQueryChange(e.target.value)}
            onKeyDown={onInputKeyDown}
          />
          <div className="mc-list" id={listId} role="listbox">
            {sections.length === 0 ? (
              <div className="mc-empty">Eşleşen model yok</div>
            ) : (
              sections.map(sec => (
                <Fragment key={sec.group}>
                  {sec.group && <div className="mc-group" role="presentation">{sec.group}</div>}
                  {sec.items.map(({ opt, idx }) => {
                    const selected = opt.id === value;
                    const label = modelGroup(opt.id) ? modelShortName(opt.id) : opt.name;
                    const showId = opt.name !== opt.id;
                    const free = isFreeModel(opt.id);
                    return (
                      <div
                        key={opt.id}
                        id={optId(idx)}
                        ref={el => {
                          if (el) optRefs.current.set(opt.id, el);
                          else optRefs.current.delete(opt.id);
                        }}
                        role="option"
                        aria-selected={selected}
                        className={"mc-item" + (idx === safeActive ? " on" : "")}
                        title={opt.id}
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => pick(opt.id)}
                      >
                        <span className="mc-name">{label}</span>
                        {showId && <span className="mc-id">{opt.id}</span>}
                        {free && <span className="mc-badge">Ücretsiz</span>}
                      </div>
                    );
                  })}
                </Fragment>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
