export type ViewId = "board" | "live" | "projects" | "teams" | "team" | "skills" | "usage";

export const VIEWS: { id: ViewId; label: string; title: string }[] = [
  { id: "board", label: "Pano", title: "Görev panosu" },
  { id: "live", label: "Canlı", title: "Canlı değişiklikler ve önizleme" },
  { id: "projects", label: "Projeler", title: "Projeler" },
  { id: "teams", label: "Takımlar", title: "Takımlar" },
  { id: "team", label: "Modeller", title: "Modeller ve zorluk seviyeleri" },
  { id: "skills", label: "Beceriler", title: "Beceriler" },
  { id: "usage", label: "Kullanım", title: "Motor kullanımı ve kota uyarıları" },
];

/** "#team" -> "team"; anything that is not a view id -> null. */
export function parseViewHash(hash: string): ViewId | null {
  const id = hash.replace(/^#/, "");
  return VIEWS.find(v => v.id === id)?.id ?? null;
}
