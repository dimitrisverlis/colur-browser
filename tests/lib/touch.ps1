# Presses a key or a place for real, on the screen that somebody looks at, and only while the window in front belongs to one of these programs.
# For keys-typing.test.mjs, which never runs without the yes of whoever works here.
# Usage: touch.ps1 -Allowed <id,id…> -Key <number>[,<number>…]   |   -Place <x,y>   |   -Front   |   -Quiet (for how many ms nobody has touched anything)
#        touch.ps1 -Lend <id>   lets this program come to the front once, as the keys of a person do when it has asked Windows for them
param([string]$Allowed = '', [string]$Key = '', [string]$Place = '', [switch]$Front, [switch]$Quiet, [uint32]$Lend = 0)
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
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int x, y; }
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out Point at);
  [StructLayout(LayoutKind.Sequential)] struct Last { public uint size, time; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref Last last);
  [DllImport("kernel32.dll")] static extern uint GetTickCount();
  [StructLayout(LayoutKind.Sequential)] struct Message { public IntPtr window; public uint kind; public IntPtr wide, low; public uint time; public Point at; public uint more; }
  [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr window, int id, uint with, uint key);
  [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr window, int id);
  [DllImport("user32.dll")] static extern bool PeekMessage(out Message message, IntPtr window, uint first, uint last, uint how);
  [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(uint process);
  // Only who has heard the last key may do that. F22 stands on no keyboard, and nobody else hears it.
  public static bool Lend(uint process) {
    Message message; bool done = false;
    if (!RegisterHotKey(IntPtr.Zero, 1, 0, 0x85)) return false;
    keybd_event(0x85, 0, 0, UIntPtr.Zero); keybd_event(0x85, 0, 2, UIntPtr.Zero);
    for (int n = 0; n < 100 && !done; n++) { if (PeekMessage(out message, IntPtr.Zero, 0x312, 0x312, 1)) done = AllowSetForegroundWindow(process); else System.Threading.Thread.Sleep(10); }
    UnregisterHotKey(IntPtr.Zero, 1);
    return done;
  }
  public static uint Quiet() { var last = new Last { size = 8 }; GetLastInputInfo(ref last); return unchecked(GetTickCount() - last.time); }
  public static uint Who() { uint process; GetWindowThreadProcessId(GetForegroundWindow(), out process); return process; }
  public static string Title() { var text = new StringBuilder(300); GetWindowText(GetForegroundWindow(), text, 300); return text.ToString(); }
}
'@
[void][Touch]::SetProcessDPIAware()
if ($Front) { return "$([Touch]::Who())|$([Touch]::Title())" }
if ($Quiet) { return [Touch]::Quiet() }
if ($Lend) { if ([Touch]::Lend($Lend)) { return 'done' } else { return 'Windows does not allow it' } }
if ($Allowed.Split(',') -notcontains [string][Touch]::Who()) { return 'somebody else is in front' }
if ($Key) { foreach ($one in $Key.Split(',')) { [Touch]::keybd_event([byte]$one, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 40; [Touch]::keybd_event([byte]$one, 0, 2, [UIntPtr]::Zero); Start-Sleep -Milliseconds 120 } }
if ($Place) {
  $before = New-Object Touch+Point; [void][Touch]::GetCursorPos([ref]$before)
  $at = $Place.Split(','); [void][Touch]::SetCursorPos([int]$at[0], [int]$at[1]); Start-Sleep -Milliseconds 120; [Touch]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 40; [Touch]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
  # Where whoever works here had left it.
  Start-Sleep -Milliseconds 120; [void][Touch]::SetCursorPos($before.x, $before.y)
}
'done'
