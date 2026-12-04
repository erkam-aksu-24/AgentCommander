import { useEffect, useState } from "react";
import type { EngineView } from "../../api/types";
import { MODEL_SEARCH_MIN, effortOptions, engineModelOptions, filterModelOptions, joinModel, splitModel } from "../../lib/models";

/** Base model select (with a search box when the list is long) plus, when the engine has efforts, an effort select. */
export function ModelPicker({ eng, value, effortTitle, className, onChange }: {
  eng: EngineView | undefined; value: string; effortTitle: string; className: string; onChange(id: string): void;
}) {
  const [query, setQuery] = useState("");
  const engId = eng?.id;
  useEffect(() => { setQuery(""); }, [engId]);

  if (!eng) { // engines not loaded yet (or an engine the server no longer knows): show the stored id only
    return <div className={className}><select className="sel" value={value} disabled><option value={value}>{value}</option></select></div>;
  }
  const { base, effort } = splitModel(value, eng);
  const all = engineModelOptions(eng, value);
  const searchable = all.length > MODEL_SEARCH_MIN;
  const filtered = searchable ? filterModelOptions(all, query) : all;
  const current = base ? all.find(m => m.id === base) : undefined;
  const options = current && !filtered.some(m => m.id === current.id) ? [current, ...filtered] : filtered;
  const efforts = effortOptions(eng);
  return (
    <div className={className}>
      {searchable && (
        <input className="inp model-search" placeholder="Model ara…" aria-label="Model ara"
          value={query} onChange={e => setQuery(e.target.value)} />
      )}
      <select className="sel" value={base} onChange={e => onChange(joinModel(e.target.value, effort, eng))}>
        {options.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      {efforts.length > 0 && (
        <select className="sel" value={effort} title={effortTitle} onChange={e => onChange(joinModel(base, e.target.value, eng))}>
          {efforts.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      )}
    </div>
  );
}
