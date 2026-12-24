# Runs a program on a Windows desktop of its own, which nobody sees, and waits until it ends. Tests use
# it so that no windows jump in front of whoever is working on this computer. The program and everything it
# starts end together with this script, for example when a test took too long: nobody would see that they still run.
# Usage: hidden.ps1 -Program <file> -Line "<arguments>" [-Desktop <name>] [-Also <name of another program that it starts>]
param([string]$Program, [string]$Line = '', [string]$Desktop = 'browser-tests', [string]$Also = '')
Add-Type @'
using System; using System.Diagnostics; using System.IO; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class Hidden {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Start { public int cb; public string reserved, desktop, title; public int x, y, w, h, cx, cy, fill, flags; public short show, more; public IntPtr more2, input, output, error; }
  [StructLayout(LayoutKind.Sequential)] struct Made { public IntPtr process, thread; public int processId, threadId; }
  [StructLayout(LayoutKind.Sequential)] struct Rights { public int size; public IntPtr who; public bool inherit; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, int flags, uint access, ref Rights rights);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr OpenDesktop(string name, int flags, bool inherit, uint access);
  [DllImport("user32.dll", SetLastError = true)] static extern bool GetUserObjectSecurity(IntPtr what, ref int which, IntPtr into, int size, out int needed);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string program, StringBuilder line, IntPtr a, IntPtr b, bool inherit, uint flags, IntPtr environment, string folder, ref Start start, out Made made);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out int code);
  // A job: Windows ends all programs in it when the last one who holds it is gone.
  [StructLayout(LayoutKind.Sequential)] struct Limits { public long processTime, jobTime; public uint flags; public UIntPtr least, most; public uint processes; public UIntPtr affinity; public uint priority, scheduling; public ulong a, b, c, d, e, f; public UIntPtr processMemory, jobMemory, peakProcess, peakJob; }
  const uint END_WITH_US = 0x2000, SUSPENDED = 4;
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr security, string name);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int what, ref Limits limits, int size);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool QueryInformationJobObject(IntPtr job, int what, IntPtr list, int size, IntPtr none);
  // The program can end to make room for its updater, which starts it again, or for the one that tells about a crash.
  static bool GoesOn(IntPtr job, string program, string also) {
    int size = 8 + 512 * IntPtr.Size;
    IntPtr list = Marshal.AllocHGlobal(size);
    try {
      if (!QueryInformationJobObject(job, 3, list, size, IntPtr.Zero)) return false;
      for (int at = 0; at < Marshal.ReadInt32(list, 4); at++) {
        try {
          string name = Process.GetProcessById((int)Marshal.ReadIntPtr(list, 8 + at * IntPtr.Size)).ProcessName;
          if (name == "updater" || name == "crashreporter" || name == program || name == also) return true;
        } catch (ArgumentException) { } catch (InvalidOperationException) { }
      }
      return false;
    } finally { Marshal.FreeHGlobal(list); }
  }
  // The same people and programs as on the desktop that everybody sees. Otherwise the part of Windows that opens locked
  // films may not come here: it runs in a box of its own.
  static IntPtr RightsOfTheUsualDesktop() {
    const int WHO = 4; int which = WHO, size;
    IntPtr usual = OpenDesktop("Default", 0, false, 0x20000);
    if (usual == IntPtr.Zero) return IntPtr.Zero;
    GetUserObjectSecurity(usual, ref which, IntPtr.Zero, 0, out size);
    IntPtr rights = Marshal.AllocHGlobal(size);
    return GetUserObjectSecurity(usual, ref which, rights, size, out size) ? rights : IntPtr.Zero;
  }
  public static int Run(string program, string line, string desktop, string also) {
    var rights = new Rights { who = RightsOfTheUsualDesktop() }; rights.size = Marshal.SizeOf(rights);
    if (CreateDesktop(desktop, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, ref rights) == IntPtr.Zero) throw new Exception("No desktop: " + Marshal.GetLastWin32Error());
    var start = new Start { desktop = desktop }; start.cb = Marshal.SizeOf(start);
    Made made;
    if (!CreateProcess(null, new StringBuilder("\"" + program + "\" " + line), IntPtr.Zero, IntPtr.Zero, false, SUSPENDED, IntPtr.Zero, null, ref start, out made)) throw new Exception("Not started: " + Marshal.GetLastWin32Error());
    var job = CreateJobObject(IntPtr.Zero, null);
    var limits = new Limits { flags = END_WITH_US };
    if (!SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(limits)) || !AssignProcessToJobObject(job, made.process)) throw new Exception("No job: " + Marshal.GetLastWin32Error());
    ResumeThread(made.thread);
    WaitForSingleObject(made.process, 0xFFFFFFFF);
    while (GoesOn(job, Path.GetFileNameWithoutExtension(program), also)) Thread.Sleep(150);
    int code; GetExitCodeProcess(made.process, out code); return code;
  }
}
'@
exit [Hidden]::Run($Program, $Line, $Desktop, $Also)
