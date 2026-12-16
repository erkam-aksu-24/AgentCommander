// Native folder picker for the dashboard. A browser page cannot learn a folder's absolute path,
// but the dashboard runs on the user's own machine, so it can open the Windows dialog itself.
import { execFile } from "node:child_process";
import { t } from "./i18n/index.js";

// Windows PowerShell (STA) + WinForms. The start folder comes in through an env var, never through the
// command line, so a path cannot inject script. The dialog is started by a background process (the
// dashboard), so Windows opens it BEHIND the app window and gives it no taskbar button. A timer that
// ticks inside the dialog's message loop finds the dialog on this thread and makes it topmost.
export const PICK_SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class CollabPick {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumThreadWindows(uint tid, EnumProc f, IntPtr l);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
  public static bool RaiseDialog() {
    IntPtr found = IntPtr.Zero;
    uint me = GetCurrentThreadId();
    EnumThreadWindows(me, (h, l) => {
      var c = new StringBuilder(64); GetClassName(h, c, 64);
      if (c.ToString() == "#32770" && IsWindowVisible(h)) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    if (found == IntPtr.Zero) return false;
    // Windows only lets the foreground app hand over the foreground. The user just clicked in the browser,
    // so share its input queue for a moment: then the dialog may come to the front and take focus.
    uint fg = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero);
    bool attached = fg != 0 && fg != me && AttachThreadInput(me, fg, true);
    SetWindowPos(found, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040); // HWND_TOPMOST, NOSIZE|NOMOVE|SHOWWINDOW
    BringWindowToTop(found);
    SetForegroundWindow(found);
    if (attached) AttachThreadInput(me, fg, false);
    return true;
  }
}
'@
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = $env:COLLAB_PICK_TITLE
$d.ShowNewFolderButton = $true
$s = $env:COLLAB_PICK_START
if ($s -and (Test-Path -LiteralPath $s -PathType Container)) { $d.SelectedPath = $s }
$t = New-Object System.Windows.Forms.Timer
$t.Interval = 100
$t.Add_Tick({ if ([CollabPick]::RaiseDialog()) { $t.Stop() } })
$t.Start()
if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }
`;

/** A dialog left open this long is closed, so a forgotten window cannot block the picker forever. */
const PICK_TIMEOUT_MS = 10 * 60_000;

let open = false;

/** Opens the folder dialog. Resolves to the chosen folder, null if cancelled, or "busy" if a dialog is already open. */
export function pickFolder(start: string): Promise<string | null | "busy"> {
  if (open) return Promise.resolve("busy");
  if (process.platform !== "win32") return Promise.reject(new Error(t("http.folderPicker.windowsOnly")));
  open = true;
  return new Promise((resolve, reject) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-Command", PICK_SCRIPT],
      { env: { ...process.env, COLLAB_PICK_START: start, COLLAB_PICK_TITLE: t("http.folderPicker.dialogTitle") }, encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024, timeout: PICK_TIMEOUT_MS },
      (err, stdout, stderr) => {
        open = false;
        // err.message repeats the whole command line (the script), so report only stderr's first line.
        const why = stderr.trim().split(/\r?\n/)[0] ?? "";
        if (err) return reject(new Error(err.killed ? t("http.folderPicker.timeout") : t("http.folderPicker.failed") + (why ? " " + why : "")));
        resolve(stdout.trim() || null);
      });
  });
}
