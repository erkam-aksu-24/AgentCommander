import { useRef, useState } from "react";
import { friendlyError } from "../../lib/errors";
import { useToast } from "../../components/Toast";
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
  const toast = useToast();

  async function editSkill(k: Skill) {
    const seq = ++editSeq;
    try {
      const r = await fetch("/api/skill?name=" + encodeURIComponent(k.name));
      const j = await r.json();
      if (seq !== editSeq) return;
      if (!r.ok || j.error) { const f = friendlyError(j.error ?? "", r.status); toast(f.message, { tone: "error", detail: f.detail }); return; }
      setForm({ name: k.name, description: k.description ?? "", content: j.content ?? "", global: !!k.global });
      formRef.current?.scrollIntoView({ behavior: "smooth" });
    } catch (e) {
      if (seq !== editSeq) return;
      const f = friendlyError(e);
      toast(f.message, { tone: "error", detail: f.detail });
    }
  }

  return (
    <div className="scroll">
      <section className="view on">
        <div className="box" title="Üst ajan göreve ilgili beceriyi atar; işçi yalnızca kendi görevine atanan (ve &quot;tüm ajanlara uygula&quot; işaretli) becerileri okur.">
          <SkillForm value={form} onChange={setForm} formRef={formRef} />
        </div>
        <SkillList onEdit={editSkill} />
      </section>
    </div>
  );
}
