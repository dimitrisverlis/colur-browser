// A small program with a field for a name and one for a password, on the screen that somebody looks at, for keys-typing.test.mjs. It writes down
// what stands in both fields, and only that. It is a program of its own, because what runs inside of PowerShell or Java is no known one.
import { execFileSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** It comes with every Windows. */
const compiler = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
export const canBuild = existsSync(compiler)

const WORDS = `using System; using System.IO; using System.Reflection; using System.Windows.Forms;
[assembly: AssemblyTitle("A program for a test")]
static class Trial {
  static string Quote(string words) { var all = new System.Text.StringBuilder(); foreach (char one in words) all.Append("\\\\u" + ((int)one).ToString("x4")); return "\\"" + all + "\\""; }
  [STAThread] static void Main(string[] args) {
    Application.EnableVisualStyles();
    var form = new Form { Text = "A window for a test", Width = 420, Height = 260, StartPosition = FormStartPosition.CenterScreen, TopMost = true };
    var name = new TextBox { Left = 30, Top = 40, Width = 340, TabIndex = 0 };
    var word = new TextBox { Left = 30, Top = 90, Width = 340, TabIndex = 1, UseSystemPasswordChar = true };
    EventHandler write = (from, what) => File.WriteAllText(args[0], "{\\"name\\":" + Quote(name.Text) + ",\\"word\\":" + Quote(word.Text) + ",\\"at\\":" + (form.ActiveControl == word ? 1 : 0) + "}");
    name.TextChanged += write; word.TextChanged += write; name.GotFocus += write; word.GotFocus += write;
    form.Controls.Add(name); form.Controls.Add(word);
    form.Shown += (from, what) => { form.Activate(); name.Focus(); write(null, null); };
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
