# Presses things in a window on the desktop that nobody sees (hidden.ps1), for what stands there before the browser itself can be driven, and
# for the questions of another browser. It does that like a screen reader, by their names: on such a desktop no window is in front, so keys
# go nowhere. Waits until a window with this title is there, or looks into all windows of one program, and says what it has pressed.
# Usage: press-there.ps1 -Title <title> | -Process <id> -Names <names with | between them> [-Desktop <name>] [-Seconds <how long>]
param([string]$Title, [int]$Process = 0, [string]$Names, [string]$Desktop = 'browser-tests', [int]$Seconds = 25)
Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text; using System.Threading; using System.Windows.Automation;
public static class Helper {
  delegate bool Each(IntPtr window, IntPtr data);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr OpenDesktop(string name, int flags, bool inherit, uint access);
  [DllImport("user32.dll")] static extern bool SetThreadDesktop(IntPtr desktop);
  [DllImport("user32.dll")] static extern bool EnumDesktopWindows(IntPtr desktop, Each each, IntPtr data);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  static List<IntPtr> Find(IntPtr desktop, string title, int program) {
    var found = new List<IntPtr>();
    EnumDesktopWindows(desktop, (window, data) => {
      var text = new StringBuilder(300);
      uint process;
      GetWindowText(window, text, 300);
      GetWindowThreadProcessId(window, out process);
      if (IsWindowVisible(window) && (program == 0 ? text.ToString() == title : process == program)) found.Add(window);
      return true;
    }, IntPtr.Zero);
    return found;
  }
  static bool PressOne(IntPtr window, string name) {
    var one = AutomationElement.FromHandle(window).FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.NameProperty, name));
    if (one == null) return false;
    object way;
    if (one.TryGetCurrentPattern(TogglePattern.Pattern, out way)) ((TogglePattern)way).Toggle();
    else if (one.TryGetCurrentPattern(InvokePattern.Pattern, out way)) ((InvokePattern)way).Invoke();
    else return false;
    return true;
  }
  public static string Press(string name, string title, int program, string[] names, int seconds) {
    var pressed = new List<string>();
    var worker = new Thread(() => {
      var desktop = OpenDesktop(name, 0, false, 0x10000000);
      if (desktop == IntPtr.Zero || !SetThreadDesktop(desktop)) return;
      for (int left = seconds * 5; left > 0 && pressed.Count < names.Length; left--, Thread.Sleep(200)) {
        foreach (var window in Find(desktop, title, program)) {
          try { if (PressOne(window, names[pressed.Count])) { pressed.Add(names[pressed.Count]); break; } }
          catch (ElementNotAvailableException) { } catch (COMException) { }
        }
      }
    });
    worker.SetApartmentState(ApartmentState.MTA);
    worker.Start();
    worker.Join();
    return string.Join("|", pressed);
  }
}
'@
[Helper]::Press($Desktop, $Title, $Process, $Names.Split('|'), $Seconds)
