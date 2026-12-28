// A small program with a field for a name and one for a password, on the screen that somebody looks at, for keys-typing.test.mjs. It writes down
// what stands in both fields, and only that. It is a program of its own, because what runs inside of PowerShell or Java is no known one.
import { execFileSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** It comes with every Windows. */
const compiler = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
export const canBuild = existsSync(compiler)

/** What Windows shows as its name. */
export const NAME_OF_WINDOW = 'A program for a test'

const WORDS = `using System; using System.IO; using System.Reflection; using System.Runtime.InteropServices; using System.Windows.Forms;
[assembly: AssemblyTitle("${NAME_OF_WINDOW}")]
static class Trial {
  [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr window, int id, uint with, uint key);
  [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr window, int id);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint how, UIntPtr more);
  // Windows lets a program come to the front only when it was the one that heard the last key. F22 stands on no keyboard.
  class Window : Form {
    public void Come() { RegisterHotKey(Handle, 1, 0, 0x85); keybd_event(0x85, 0, 0, UIntPtr.Zero); keybd_event(0x85, 0, 2, UIntPtr.Zero); }
    protected override void WndProc(ref Message message) { if (message.Msg == 0x312) { UnregisterHotKey(Handle, 1); SetForegroundWindow(Handle); } base.WndProc(ref message); }
  }
  static string Quote(string words) { var all = new System.Text.StringBuilder(); foreach (char one in words) all.Append("\\\\u" + ((int)one).ToString("x4")); return "\\"" + all + "\\""; }
  [STAThread] static void Main(string[] args) {
    Application.EnableVisualStyles();
    var form = new Window { Text = "A window for a test", Width = 420, Height = 260, StartPosition = FormStartPosition.CenterScreen, TopMost = true, KeyPreview = true };
    var name = new TextBox { Left = 30, Top = 40, Width = 340, TabIndex = 0 };
    var word = new TextBox { Left = 30, Top = 90, Width = 340, TabIndex = 1, UseSystemPasswordChar = true };
    EventHandler write = (from, what) => File.WriteAllText(args[0], "{\\"name\\":" + Quote(name.Text) + ",\\"word\\":" + Quote(word.Text) + ",\\"at\\":" + (form.ActiveControl == word ? 1 : 0) + "}");
    name.TextChanged += write; word.TextChanged += write; name.GotFocus += write; word.GotFocus += write;
    form.Controls.Add(name); form.Controls.Add(word);
    form.Shown += (from, what) => { form.Come(); name.Focus(); write(null, null); };
    // With F9 it begins anew.
    form.KeyDown += (from, what) => { if (what.KeyCode == Keys.F9) { word.Text = name.Text = ""; name.Focus(); } };
    Application.Run(form);
  }
}
`

/** Makes it in this folder and gives back where it is. */
export function buildWindow(folder) {
  const [source, program] = ['trial.cs', 'trial.exe'].map(name => path.join(folder, name))
  writeFileSync(source, WORDS)
  execFileSync(compiler, ['/nologo', '/target:winexe', `/out:${program}`, source], { windowsHide: true })
  return program
}
