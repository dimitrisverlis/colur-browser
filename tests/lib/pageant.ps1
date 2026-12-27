# Asks for keys as PuTTY and WinSCP do, through a window with the name Pageant, on the desktop that nobody sees (hidden.ps1). All questions go at
# once. Prints the first letter of each answer as JSON, 0 when nobody has answered.
# Usage: pageant.ps1 -Questions "<base64>,<base64>" [-Promised]      promised: memory that is not given yet
param([string]$Questions = '', [switch]$Promised, [string]$Desktop = 'browser-tests')
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Threading;
public static class Putty {
  [StructLayout(LayoutKind.Sequential)] struct Copy { public IntPtr kind; public int size; public IntPtr data; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr OpenDesktop(string name, int flags, bool inherit, uint access);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SetThreadDesktop(IntPtr desktop);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string kind, string title);
  [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr from, ref Copy what);
  [DllImport("kernel32.dll", CharSet = CharSet.Ansi, SetLastError = true)] static extern IntPtr CreateFileMappingA(IntPtr file, IntPtr rules, uint how, uint high, uint low, string name);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr MapViewOfFile(IntPtr map, uint how, uint high, uint low, IntPtr size);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  static int Ask(byte[] question, bool promised, string desktop) {
    if (!SetThreadDesktop(OpenDesktop(desktop, 0, false, 0x10000000))) return -1;
    var window = FindWindow("Pageant", "Pageant");
    if (window == IntPtr.Zero) return -2;
    string name = "PageantRequest" + GetCurrentThreadId().ToString("x8");
    // PAGE_READWRITE, and with SEC_RESERVE it is only promised.
    var map = CreateFileMappingA((IntPtr)(-1), IntPtr.Zero, promised ? 0x4000004u : 4u, 0, 8192, name);
    var view = MapViewOfFile(map, 2, 0, 0, IntPtr.Zero);
    if (!promised) {
      for (int at = 0; at < 4; at++) Marshal.WriteByte(view, at, (byte)(question.Length >> (24 - 8 * at)));
      Marshal.Copy(question, 0, IntPtr.Add(view, 4), question.Length);
    }
    var words = Marshal.StringToHGlobalAnsi(name);
    var copy = new Copy { kind = (IntPtr)0x804E50BA, size = name.Length + 1, data = words };
    var done = SendMessage(window, 0x4A, IntPtr.Zero, ref copy);
    return done == IntPtr.Zero || promised ? 0 : Marshal.ReadByte(view, 4);
  }
  public static int[] All(string[] questions, bool promised, string desktop) {
    var answers = new int[questions.Length]; var threads = new Thread[questions.Length];
    for (int n = 0; n < questions.Length; n++) { int at = n; threads[n] = new Thread(() => { answers[at] = Ask(Convert.FromBase64String(questions[at]), promised, desktop); }); threads[n].Start(); Thread.Sleep(150); }
    foreach (var one in threads) one.Join();
    return answers;
  }
}
'@
ConvertTo-Json -Compress -InputObject @([Putty]::All($Questions.Split(','), $Promised, $Desktop))
