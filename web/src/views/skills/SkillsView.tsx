import { useRef, useState } from "react";
import type { Skill } from "../../api/types";
import { EMPTY_SKILL_FORM } from "../../lib/skills";
import { SkillForm } from "./SkillForm";
import { SkillList } from "./SkillList";

export function SkillsView() {
  // Kept across state refreshes: the form is local, only editSkill and the form itself replace it.
  const [form, setForm] = useState(EMPTY_SKILL_FORM);
  const formRef = useRef<HTMLFormElement>(null);

  async function editSkill(k: Skill) {
    try {
      const r = await fetch("/api/skill?name=" + encodeURIComponent(k.name));
      const j = await r.json();
      if (!r.ok || j.error) { alert(j.error ?? "Beceri okunamadı"); return; }
      setForm({ name: k.name, description: k.description ?? "", content: j.content ?? "", global: !!k.global });
      formRef.current?.scrollIntoView({ behavior: "smooth" });
    } catch (e) {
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
