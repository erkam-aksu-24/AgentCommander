import { useState, type FormEvent } from "react";
import { useApp } from "../../api/AppState";

export function NewProjectForm() {
  const { act } = useApp();
  const [name, setName] = useState("");
  const [path, setPath] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await act("/api/project", { name, path });
    if (r) { setName(""); setPath(""); }
  };

  return (
    <form className="projform" onSubmit={e => void submit(e)}>
      <input className="inp name" name="name" placeholder="proje adı" required maxLength={60} value={name} onChange={e => setName(e.target.value)} />
      <input className="inp grow" name="path" placeholder="C:/Users/siz/projem" required maxLength={500} value={path} onChange={e => setPath(e.target.value)} />
      <button className="btn pri">Projeyi ekle</button>
    </form>
  );
}
