# Eyes and hands for programs on the desktop that nobody sees (hidden.ps1). Prints JSON.
# Usage: desktop.ps1 -Do list                                    every window and what stands in it
#        desktop.ps1 -Do press -Kind <class> -Name "Install"     the button whose name begins like this
#        desktop.ps1 -Do enter -Kind <class> -Name "Cancel"       goes there with the Tab key and presses Enter
#        desktop.ps1 -Do type -Kind <class> -Name "words"        puts these into its first field
#        desktop.ps1 -Do key -Kind <class> -Name 13              presses the key with this number where the keyboard is
#        desktop.ps1 -Do ctrl -Kind <class> -Name 13             the same key while Ctrl is held
#        desktop.ps1 -Do click -Kind <class> -Name "40,30"       a press of the mouse there, counted from its corner
#        desktop.ps1 -Do close -Kind <class>
#        desktop.ps1 -Do picture -Kind <class> -Out <file.png>
param([string]$Do = 'list', [string]$Kind = '', [string]$Name = '', [string]$Out = '', [string]$Desktop = 'browser-tests')
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Collections.Generic; using System.Drawing; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class Hands {
  public class Seen { public long window; public uint process; public int left, top, width, height; public string kind, title; public List<string> inside = new List<string>(); }
  delegate bool Each(IntPtr window, IntPtr data);
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int left, top, right, bottom; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr OpenDesktop(string name, int flags, bool inherit, uint access);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SetThreadDesktop(IntPtr desktop);
  [DllImport("user32.dll")] static extern bool EnumDesktopWindows(IntPtr desktop, Each each, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr window, Each each, IntPtr data);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr wide, StringBuilder text, uint flags, uint ms, out IntPtr result);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint message, IntPtr wide, IntPtr low);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr window, IntPtr to, uint how);
  [StructLayout(LayoutKind.Sequential)] struct Focus { public int size, flags; public IntPtr active, focus, capture, menu, move, caret; public Rect rect; }
  [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread, ref Focus info);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")] static extern IntPtr SendWords(IntPtr window, uint message, IntPtr wide, string text, uint flags, uint ms, out IntPtr result);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint from, uint to, bool on);
  [DllImport("user32.dll")] static extern bool GetKeyboardState(byte[] keys);
  [DllImport("user32.dll")] static extern bool SetKeyboardState(byte[] keys);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  static IEnumerable<string> RowsOf(IntPtr list) {
    IntPtr count, same, chosen;
    SendMessageTimeout(list, 0x18B, IntPtr.Zero, null, 2, 1000, out count);
    SendMessageTimeout(list, 0x188, IntPtr.Zero, null, 2, 1000, out chosen);
    for (int at = 0; at < (int)count; at++) { var text = new StringBuilder(1024); SendMessageTimeout(list, 0x189, (IntPtr)at, text, 2, 1000, out same); yield return (at == (int)chosen ? "> " : "") + text; }
  }
  static string KindOf(IntPtr window) { var name = new StringBuilder(256); GetClassName(window, name, 256); return name.ToString(); }
  static string TextOf(IntPtr window) { var text = new StringBuilder(2048); IntPtr same; SendMessageTimeout(window, 0xD, (IntPtr)2048, text, 2, 1000, out same); return text.ToString(); }
  static List<Seen> all = new List<Seen>();
  static Exception problem;
  public static List<Seen> Do(string what, string kind, string name, string file, string desktop) {
    // Only a thread without windows of its own can go to another desktop.
    var thread = new Thread(() => { try { Act(what, kind, name, file, desktop); } catch (Exception one) { problem = one; } });
    thread.Start(); thread.Join();
    if (problem != null) throw problem;
    return all;
  }
  static void Act(string what, string kind, string name, string file, string desktop) {
    SetProcessDPIAware();
    var place = OpenDesktop(desktop, 0, false, 0x10000000);
    if (place == IntPtr.Zero) return;
    if (!SetThreadDesktop(place)) throw new Exception("Not on that desktop: " + Marshal.GetLastWin32Error());
    IntPtr target = IntPtr.Zero, button = IntPtr.Zero, field = IntPtr.Zero;
    EnumDesktopWindows(place, (window, data) => {
      if (!IsWindowVisible(window) || (kind != "" && KindOf(window) != kind)) return true;
      var seen = new Seen { window = (long)window, kind = KindOf(window), title = TextOf(window) };
      GetWindowThreadProcessId(window, out seen.process);
      Rect size; GetWindowRect(window, out size); seen.left = size.left; seen.top = size.top; seen.width = size.right - size.left; seen.height = size.bottom - size.top;
      EnumChildWindows(window, (child, more) => {
        string text = TextOf(child);
        if (field == IntPtr.Zero && KindOf(child) == "Edit") field = child;
        if (KindOf(child) == "ListBox") foreach (string row in RowsOf(child)) seen.inside.Add("Row: " + row);
        if (text != "") seen.inside.Add(KindOf(child) + ": " + text);
        if (name != "" && button == IntPtr.Zero && KindOf(child) == "Button" && text.StartsWith(name)) button = child;
        return true;
      }, IntPtr.Zero);
      all.Add(seen);
      if (target == IntPtr.Zero) target = window;
      return true;
    }, IntPtr.Zero);
    if (what == "press") { if (button == IntPtr.Zero) throw new Exception("No button: " + name); PostMessage(button, 0xF5, IntPtr.Zero, IntPtr.Zero); }
    if (what == "enter") {
      if (button == IntPtr.Zero) throw new Exception("No button: " + name);
      uint process, thread = GetWindowThreadProcessId(target, out process);
      var info = new Focus(); info.size = Marshal.SizeOf(info);
      for (int n = 0; GetGUIThreadInfo(thread, ref info) && info.focus != button; n++) {
        if (n == 20) throw new Exception("The keyboard does not get to: " + name);
        PostMessage(info.focus == IntPtr.Zero ? target : info.focus, 0x100, (IntPtr)9, IntPtr.Zero);
        Thread.Sleep(80);
      }
      PostMessage(button, 0x100, (IntPtr)13, IntPtr.Zero);
    }
    if (what == "type") { if (field == IntPtr.Zero) throw new Exception("No field"); IntPtr done; SendWords(field, 0xC, IntPtr.Zero, name, 2, 2000, out done); }
    if (what == "key") {
      uint process, thread = GetWindowThreadProcessId(target, out process);
      var info = new Focus(); info.size = Marshal.SizeOf(info);
      GetGUIThreadInfo(thread, ref info);
      PostMessage(info.focus == IntPtr.Zero ? target : info.focus, 0x100, (IntPtr)int.Parse(name), IntPtr.Zero);
    }
    if (what == "ctrl") {
      // Two threads that hear together also share which keys are held. No other window hears of it.
      uint process, thread = GetWindowThreadProcessId(target, out process), mine = GetCurrentThreadId();
      var info = new Focus(); info.size = Marshal.SizeOf(info);
      GetGUIThreadInfo(thread, ref info);
      if (!AttachThreadInput(mine, thread, true)) throw new Exception("It does not hear together with us");
      var keys = new byte[256]; GetKeyboardState(keys); keys[0x11] = 0x80; SetKeyboardState(keys);
      PostMessage(info.focus == IntPtr.Zero ? target : info.focus, 0x100, (IntPtr)int.Parse(name), IntPtr.Zero);
      Thread.Sleep(300);
      keys[0x11] = 0; SetKeyboardState(keys); AttachThreadInput(mine, thread, false);
    }
    if (what == "click" && target != IntPtr.Zero) {
      var at = name.Split(','); var spot = (IntPtr)(int.Parse(at[1]) << 16 | int.Parse(at[0]));
      PostMessage(target, 0x200, IntPtr.Zero, spot); Thread.Sleep(80); PostMessage(target, 0x201, (IntPtr)1, spot); PostMessage(target, 0x202, IntPtr.Zero, spot);
    }
    if (what == "close" && target != IntPtr.Zero) PostMessage(target, 0x10, IntPtr.Zero, IntPtr.Zero);
    if (what == "picture" && target != IntPtr.Zero) {
      Rect box; GetWindowRect(target, out box);
      using (var picture = new Bitmap(box.right - box.left, box.bottom - box.top)) {
        using (var pen = Graphics.FromImage(picture)) { var to = pen.GetHdc(); PrintWindow(target, to, 2); pen.ReleaseHdc(to); }
        picture.Save(file);
      }
    }
  }
}
'@
$found = @([Hands]::Do($Do, $Kind, $Name, $Out, $Desktop) | ForEach-Object { @{ window = $_.window; process = $_.process; left = $_.left; top = $_.top; width = $_.width; height = $_.height; kind = $_.kind; title = $_.title; inside = @($_.inside) } })
[Console]::OutputEncoding = [Text.Encoding]::UTF8
ConvertTo-Json -InputObject $found -Depth 4 -Compress
