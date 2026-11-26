import type { SkillFormValue } from "../../lib/skills";

// Placeholder: the real form (inputs, file picker, save) is built in Task 2.
export function SkillForm({ formRef }: {
  value: SkillFormValue;
  onChange: (v: SkillFormValue) => void;
  formRef: React.RefObject<HTMLFormElement | null>;
}) {
  return <form ref={formRef} />;
}
