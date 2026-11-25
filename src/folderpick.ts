// Native folder picker for the dashboard. A browser page cannot learn a folder's absolute path,
// but the dashboard runs on the user's own machine, so it can open the Windows dialog itself.
import { execFile } from "node:child_process";

// Windows PowerShell (STA) + WinForms. The start folder comes in through an env var, never through the
// command line, so a path cannot inject script. A hidden TopMost owner keeps the dialog above the app window.
export const PICK_SCRIPT = [
  "Add-Type -AssemblyName System.Windows.Forms",
  "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
  "$d = New-Object System.Windows.Forms.FolderBrowserDialog",
  "$d.Description = 'Proje klasörünü seçin'",
  "$d.ShowNewFolderButton = $true",
  "$s = $env:COLLAB_PICK_START",
  "if ($s -and (Test-Path -LiteralPath $s -PathType Container)) { $d.SelectedPath = $s }",
  "$o = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }",
  "if ($d.ShowDialog($o) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }",
].join("\n");

let open = false;

/** Opens the folder dialog. Resolves to the chosen folder, null if cancelled, or "busy" if a dialog is already open. */
export function pickFolder(start: string): Promise<string | null | "busy"> {
  if (open) return Promise.resolve("busy");
  if (process.platform !== "win32") return Promise.reject(new Error("Klasör seçici yalnızca Windows'ta çalışır."));
  open = true;
  return new Promise((resolve, reject) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-Command", PICK_SCRIPT],
      { env: { ...process.env, COLLAB_PICK_START: start }, encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 },
      (err, stdout) => {
        open = false;
        if (err) return reject(new Error("Klasör seçici açılamadı: " + err.message));
        const p = stdout.trim();
        resolve(p || null);
      });
  });
}
