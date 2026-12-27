# Notes every visible top-level window that appears after it starts, every 50 ms: which program, class, title, place, first and last seen.
param([string]$Out, [int]$Seconds)
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices; using System.Text;
public static class LabWatch {
  delegate bool Each(IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint p);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w, out Rect r);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr w, StringBuilder s, int n);
  public class Seen { public string program, kind, title; public uint pid; public int width, height; public long firstMs, lastMs; public bool before; }
  public static readonly Dictionary<IntPtr, Seen> All = new Dictionary<IntPtr, Seen>();
  public static int Looks;
  public static void Look(long now) {
    bool first = Looks++ == 0;
    EnumWindows(delegate(IntPtr w, IntPtr l) {
      if (!IsWindowVisible(w)) return true;
      Rect r; GetWindowRect(w, out r);
      Seen s;
      if (!All.TryGetValue(w, out s)) {
        uint p; GetWindowThreadProcessId(w, out p);
        StringBuilder c = new StringBuilder(200); GetClassName(w, c, 200);
        string name = "ended"; try { name = Process.GetProcessById((int)p).ProcessName; } catch { }
        s = new Seen { program = name, kind = c.ToString(), pid = p, firstMs = now, before = first }; All[w] = s;
      }
      StringBuilder t = new StringBuilder(300); GetWindowText(w, t, 300);
      s.title = t.ToString(); s.width = r.R - r.L; s.height = r.B - r.T; s.lastMs = now;
      return true;
    }, IntPtr.Zero);
  }
}
'@
$began = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
do { [LabWatch]::Look([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()); if ([LabWatch]::Looks -eq 1) { Set-Content "$Out.ready" 1 }; Start-Sleep -Milliseconds 50 } while (([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - $began) -lt $Seconds * 1000 -and -not (Test-Path "$Out.stop"))
$new = @([LabWatch]::All.Values | Where-Object { -not $_.before })
[IO.File]::WriteAllText($Out, (@{ looks = [LabWatch]::Looks; visibleBefore = @([LabWatch]::All.Values | Where-Object before).Count; new = $new } | ConvertTo-Json -Depth 5))
