// Placeholder: Task 5 fills in the API/channel body. Props are final.
export function BridgeDialog({ a, b, onClose }: { a: string; b: string; onClose: () => void }) {
  return (
    <>
      <h2>{a + " ↔ " + b}</h2>
      <div className="acts"><button className="btn" onClick={onClose}>Kapat</button></div>
    </>
  );
}
