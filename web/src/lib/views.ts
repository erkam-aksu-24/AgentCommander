export type ViewId = "board" | "live" | "projects" | "teams" | "team" | "skills" | "usage";

export const VIEWS: { id: ViewId; label: string; icon: string; title: string }[] = [
  { id: "board", label: "Pano", icon: "nav-pano.svg", title: "Görev panosu" },
  { id: "live", label: "Canlı", icon: "nav-pano.svg", title: "Canlı değişiklikler ve önizleme" },
  { id: "projects", label: "Projeler", icon: "nav-projeler.svg", title: "Projeler" },
  { id: "teams", label: "Takımlar", icon: "nav-ajanlar.svg", title: "Takımlar" },
  { id: "team", label: "Modeller", icon: "nav-ajanlar.svg", title: "Modeller ve zorluk seviyeleri" },
  { id: "skills", label: "Beceriler", icon: "nav-beceriler.svg", title: "Beceriler" },
  { id: "usage", label: "Kullanım", icon: "nav-ajanlar.svg", title: "Motor kullanımı ve kota uyarıları" },
];

/** "#team" -> "team"; anything that is not a view id -> null. */
export function parseViewHash(hash: string): ViewId | null {
  const id = hash.replace(/^#/, "");
  return VIEWS.find(v => v.id === id)?.id ?? null;
}
