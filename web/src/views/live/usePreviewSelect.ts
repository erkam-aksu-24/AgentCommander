export type Preview = { url: string; note: string; suggested: string; reselect: () => void };

// Placeholder: task 3 fills in POST /api/preview/select.
export function usePreviewSelect(_src: string, ext: string): Preview {
  return { url: ext, note: "", suggested: "", reselect: () => {} };
}
