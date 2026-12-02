import type { EngineView } from "../../api/types";
import { effortOptions, engineModelOptions, joinModel, splitModel } from "../../lib/models";

/** Base model select plus, when the engine has efforts, an effort select; `onChange` gets the joined model id. */
export function ModelPicker({ eng, value, effortTitle, className, onChange }: {
  eng: EngineView | undefined; value: string; effortTitle: string; className: string; onChange(id: string): void;
}) {
  if (!eng) { // engines not loaded yet (or an engine the server no longer knows): show the stored id only
    return <div className={className}><select className="sel" value={value} disabled><option value={value}>{value}</option></select></div>;
  }
  const { base, effort } = splitModel(value, eng);
  const efforts = effortOptions(eng);
  return (
    <div className={className}>
      <select className="sel" value={base} onChange={e => onChange(joinModel(e.target.value, effort, eng))}>
        {engineModelOptions(eng, value).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      {efforts.length > 0 && (
        <select className="sel" value={effort} title={effortTitle} onChange={e => onChange(joinModel(base, e.target.value, eng))}>
          {efforts.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      )}
    </div>
  );
}
