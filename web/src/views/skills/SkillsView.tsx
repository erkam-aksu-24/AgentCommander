import { useRef, useState } from "react";
import type { Skill } from "../../api/types";
import { EMPTY_SKILL_FORM, type SkillFormValue } from "../../lib/skills";
import { SkillForm } from "./SkillForm";
import { SkillList } from "./SkillList";

// The unsaved form lives outside the component because the skills view unmounts on every view
// switch; the old UI only hid the section, so its values survived the same way.
let skillDraft: SkillFormValue = EMPTY_SKILL_FORM;
// Only the latest Düzenle click may fill the form; module-level so it also spans remounts.
let editSeq = 0;

export function SkillsView() {
  const [form, setFormState] = useState(() => skillDraft);
  const setForm = (v: SkillFormValue) => {
    skillDraft = v;
    setFormState(v);
  };
  const formRef = useRef<HTMLFormElement>(null);

  async function editSkill(k: Skill) {
    const seq = ++editSeq;
    try {
      const r = await fetch("/api/skill?name=" + encodeURIComponent(k.name));
      const j = await r.json();
      if (seq !== editSeq) return;
      if (!r.ok || j.error) { alert(j.error ?? "Beceri okunamadı"); return; }
      setForm({ name: k.name, description: k.description ?? "", content: j.content ?? "", global: !!k.global });
      formRef.current?.scrollIntoView({ behavior: "smooth" });
    } catch (e) {
      if (seq !== editSeq) return;
      alert(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="scroll">
      <section className="view on">
        <div className="box">
          <div className="boxh">
            <h3>Beceri kitaplığı</h3>
            <span className="sub">Üst ajan göreve ilgili beceriyi atar; işçi yalnızca kendi görevine atanan (ve "tüm ajanlara uygula" işaretli) becerileri okur.</span>
          </div>
          <SkillForm value={form} onChange={setForm} formRef={formRef} />
        </div>
        <SkillList onEdit={editSkill} />
      </section>
    </div>
  );
}
