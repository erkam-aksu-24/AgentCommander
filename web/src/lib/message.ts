/** Splits message text on backticks into plain and inline-code parts. An unclosed backtick stays plain text. */
export function splitCode(text: string): { code: boolean; text: string }[] {
  const parts = text.split("`");
  const out: { code: boolean; text: string }[] = [];
  parts.forEach((p, i) => {
    if (i % 2 === 1 && i < parts.length - 1) out.push({ code: true, text: p });
    else if (i % 2 === 1) out.push({ code: false, text: "`" + p });
    else if (p) out.push({ code: false, text: p });
  });
  return out;
}
