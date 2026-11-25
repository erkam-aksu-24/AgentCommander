import type { Team } from "../../api/types";

// Placeholder: Task 4 fills in the form body. Props are final.
export function TeamEditor({ team, onDone }: { team: Team | null; onDone: () => void }) {
  return (
    <>
      <h2>{team ? team.name + " takımı" : "Yeni takım"}</h2>
      <div className="acts"><button className="btn" onClick={onDone}>Vazgeç</button></div>
    </>
  );
}
