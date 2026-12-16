import { useLayoutEffect, useRef, useState } from "react";
import { useApp } from "../../api/AppState";
import { EMPTY_SKILL_FORM, nameFromFile } from "../../lib/skills";
import type { SkillFormValue } from "../../lib/skills";

export function SkillForm({ value, onChange, formRef }: {
  value: SkillFormValue;
  onChange: (v: SkillFormValue) => void;
  formRef: React.RefObject<HTMLFormElement | null>;
}) {
  const { act } = useApp();
  // Bumping the key remounts the file input, which clears its selection.
  const [fileKey, setFileKey] = useState(0);
  // The file read finishes later; use the latest value so edits made meanwhile are kept.
  const latest = useRef(value);
  useLayoutEffect(() => { latest.current = value; });

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      const content = String(rd.result).slice(0, 120000);
      const cur = latest.current;
      onChange({ ...cur, content, name: cur.name || nameFromFile(file.name) });
    };
    rd.readAsText(file);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await act("/api/skill", {
      name: value.name, description: value.description, content: value.content, global: value.global,
    });
    if (r) {
      onChange(EMPTY_SKILL_FORM);
      setFileKey(k => k + 1);
    }
  }

  return (
    <form ref={formRef} className="skillform" onSubmit={submit}>
      <div className="skrow">
        <label className="fld name"><span>Beceri adı</span>
          <input className="inp" name="name" placeholder="Örn: WCAG Karşıtlık Denetimi" required maxLength={60}
            value={value.name} onChange={e => onChange({ ...value, name: e.target.value })} />
        </label>
        <label className="fld grow"><span>Kısa yönerge</span>
          <input className="inp" name="description" placeholder="Ajan bu beceriyi ne zaman uygulasın? (üst ajan buna bakarak seçer)" maxLength={600}
            value={value.description} onChange={e => onChange({ ...value, description: e.target.value })} />
        </label>
        <button className="btn pri">Beceri ekle</button>
      </div>
      <textarea name="content" placeholder="İçerik (dosya seçerseniz buraya dolar; elle de yazabilirsiniz)" required
        value={value.content} onChange={e => onChange({ ...value, content: e.target.value })} />
      <div className="row">
        <input key={fileKey} type="file" aria-label="Beceri dosyası" accept=".md,.txt,.json,.yaml,.yml,text/*" onChange={onFile} />
        <label className="chk">
          <input type="checkbox" name="global" checked={value.global}
            onChange={e => onChange({ ...value, global: e.target.checked })} />
          tüm ajanlara uygula (uzun becerilerde işaretlemeyin)
        </label>
      </div>
    </form>
  );
}
