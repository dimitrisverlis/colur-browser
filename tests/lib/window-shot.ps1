# Takes a picture of one window exactly as the screen shows it, with the Windows glass behind it.
# Only the area of that window is copied. Usage: window-shot.ps1 -ProcessId 123 -Out picture.png
param([Parameter(Mandatory)][int]$ProcessId, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class Win {
  public delegate bool Each(IntPtr window, IntPtr data);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr data);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr window, int what, out Rect rect, int size);
  public static IntPtr Find(uint wanted) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((window, data) => {
      uint process; GetWindowThreadProcessId(window, out process);
      var name = new StringBuilder(64); GetClassName(window, name, 64);
      if (process == wanted && IsWindowVisible(window) && name.ToString() == "MozillaWindowClass") { found = window; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
'@
[Win]::SetProcessDPIAware() | Out-Null
$window = [Win]::Find($ProcessId)
if ($window -eq [IntPtr]::Zero) { throw "Process $ProcessId has no browser window" }
# Above everything for the moment of the picture, so that no other window can be in it.
[Win]::SetWindowPos($window, [IntPtr](-1), 0, 0, 0, 0, 0x13) | Out-Null
[Win]::SetForegroundWindow($window) | Out-Null
Start-Sleep -Milliseconds 700
$rect = New-Object Win+Rect
[Win]::DwmGetWindowAttribute($window, 9, [ref]$rect, 16) | Out-Null
$picture = New-Object System.Drawing.Bitmap ($rect.Right - $rect.Left), ($rect.Bottom - $rect.Top)
$graphics = [System.Drawing.Graphics]::FromImage($picture)
$graphics.CopyFromScreen($rect.Left, $rect.Top, 0, 0, $picture.Size)
$graphics.Dispose()
[Win]::SetWindowPos($window, [IntPtr](-2), 0, 0, 0, 0, 0x13) | Out-Null
$picture.Save($Out)
"$($picture.Width)x$($picture.Height) in front: $([Win]::GetForegroundWindow() -eq $window)"
