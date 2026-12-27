# Presses a key or a place for real, on the screen that somebody looks at, and only while the window in front belongs to one of these programs.
# For keys-typing.test.mjs, which never runs without the yes of whoever works here.
# Usage: touch.ps1 -Allowed <id,id…> -Key <number>[,<number>…]   |   -Place <x,y>   |   -Front
param([string]$Allowed = '', [string]$Key = '', [string]$Place = '', [switch]$Front)
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class Touch {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint how, UIntPtr more);
  [DllImport("user32.dll")] public static extern void mouse_event(uint how, int x, int y, uint data, UIntPtr more);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static uint Who() { uint process; GetWindowThreadProcessId(GetForegroundWindow(), out process); return process; }
  public static string Title() { var text = new StringBuilder(300); GetWindowText(GetForegroundWindow(), text, 300); return text.ToString(); }
}
'@
[void][Touch]::SetProcessDPIAware()
if ($Front) { return "$([Touch]::Who())|$([Touch]::Title())" }
if ($Allowed.Split(',') -notcontains [string][Touch]::Who()) { return 'somebody else is in front' }
if ($Key) { foreach ($one in $Key.Split(',')) { [Touch]::keybd_event([byte]$one, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 40; [Touch]::keybd_event([byte]$one, 0, 2, [UIntPtr]::Zero); Start-Sleep -Milliseconds 120 } }
if ($Place) { $at = $Place.Split(','); [void][Touch]::SetCursorPos([int]$at[0], [int]$at[1]); Start-Sleep -Milliseconds 120; [Touch]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 40; [Touch]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) }
'done'
