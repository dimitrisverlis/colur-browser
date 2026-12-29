// A finger that is made up. No test may ask anybody for theirs, so for a test the program for passwords says that this computer knows none. Here a small
// program stands between the browser and that one, and answers where Windows would: it knows the main password, as Windows Hello does in its own way.
// What the real program does about a finger is tried in keys/tests/desk.rs.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { brand } from '../../scripts/lib/brand.mjs'
import { keysPath } from './keys.mjs'

/** It comes with every Windows. */
const compiler = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
export const skip = !existsSync(compiler) && 'this Windows cannot make a small program'

// What it remembers lies beside it: `real` is the way to the program, `password` the main one as JSON writes it, `on`, `renewed`, and `away` as long as
// somebody else sits there.
const WORDS = `using System; using System.Collections.Generic; using System.Diagnostics; using System.IO; using System.Linq; using System.Text; using System.Text.RegularExpressions;
static class Between {
  static string At(string name) { return Path.Combine(AppDomain.CurrentDomain.BaseDirectory, name); }
  static bool Has(string name) { return File.Exists(At(name)); }
  static string Read(string name) { return Has(name) ? File.ReadAllText(At(name), new UTF8Encoding(false)) : ""; }
  static void Put(string name, string words) { if (words == null) File.Delete(At(name)); else File.WriteAllText(At(name), words, new UTF8Encoding(false)); }
  static string Part(string line, string name) { var found = Regex.Match(line, "\\"" + name + "\\":(\\"(?:[^\\"\\\\\\\\]|\\\\\\\\.)*\\"|\\\\w+)"); return found.Success ? found.Groups[1].Value : ""; }
  static readonly object turn = new object();
  static int Main(string[] args) {
    var start = new ProcessStartInfo(Read("real"), string.Join(" ", args.Select(one => "\\"" + one + "\\""))) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true };
    var real = Process.Start(start);
    if (!args.Contains("--talk")) { real.WaitForExit(); return real.ExitCode; }
    var to = new StreamWriter(real.StandardInput.BaseStream, new UTF8Encoding(false)) { AutoFlush = true };
    var from = new StreamReader(real.StandardOutput.BaseStream, new UTF8Encoding(false));
    var back = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
    var waiting = new Dictionary<string, Action>();
    Action<string> say = line => { lock (turn) back.Write(line + "\\n"); };
    Action<string> ask = line => to.Write(line + "\\n");
    const string NEWS = "987654321";
    var mayRenew = false;
    new System.Threading.Thread(() => {
      for (string line; (line = from.ReadLine()) != null; ) {
        line = line.Replace("\\"hello\\":{\\"can\\":false,\\"on\\":false}", "\\"hello\\":{\\"can\\":true,\\"on\\":" + (Has("on") ? "true" : "false") + "}").Replace("\\"renewed\\":null", "\\"renewed\\":" + (Has("renewed") ? Read("renewed") : "null"));
        var n = Part(line, "n");
        if (n == NEWS) { say("{\\"now\\":" + Regex.Match(line, "\\"is\\":(.*),\\"n\\":\\\\d+}$").Groups[1].Value + "}"); continue; }
        Action then = null;
        lock (waiting) if (waiting.TryGetValue(n, out then)) waiting.Remove(n);
        if (then != null && line.Contains("\\"is\\":")) { then(); ask("{\\"n\\":" + NEWS + ",\\"do\\":\\"state\\"}"); }
        say(line);
      }
      Environment.Exit(0);
    }) { IsBackground = true }.Start();
    var here = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    for (string line; (line = here.ReadLine()) != null; ) {
      string n = Part(line, "n"), what = Part(line, "do").Trim('"'), head = "{\\"n\\":" + n + ",";
      Action<string, Action> instead = (words, then) => { lock (waiting) waiting[n] = then; ask(head + words + "}"); };
      Action no = () => say(head + "\\"wrong\\":\\"locked\\"}");
      if ((what == "hello" || what == "renewBegin") && Has("away")) no();
      else if (what == "hello") { mayRenew = line.Contains("\\"renews\\":true"); instead("\\"do\\":\\"unlock\\",\\"password\\":" + Read("password"), () => { }); }
      else if (what == "renewBegin") { mayRenew = true; say(head + "\\"is\\":true}"); }
      else if (what == "renewPassword" && !mayRenew) no();
      else if (what == "renewPassword") {
        var next = Part(line, "new");
        instead("\\"do\\":\\"changePassword\\",\\"old\\":" + Read("password") + ",\\"new\\":" + next, () => { mayRenew = false; Put("password", next); Put("on", null); Put("renewed", ((long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds).ToString()); });
      }
      else if (what == "helloOn") { var mine = Part(line, "password"); instead("\\"do\\":\\"check\\",\\"password\\":" + mine, () => { Put("password", mine); Put("on", "yes"); }); }
      else if (what == "helloOff") instead("\\"do\\":\\"check\\",\\"password\\":" + Part(line, "password"), () => Put("on", null));
      else ask(line);
    }
    to.Close();
    real.WaitForExit(5000);
    return 0;
  }
}`

/** In a folder of its own: { folder, away }. The browser of a test takes it for the program when \`GreBinD\` leads there. */
export function finger(t) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'finger-'))
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }))
  writeFileSync(path.join(folder, 'between.cs'), `﻿${WORDS}`)
  execFileSync(compiler, ['/nologo', '/target:winexe', `/out:${path.join(folder, `${brand.exe}-keys.exe`)}`, path.join(folder, 'between.cs')])
  writeFileSync(path.join(folder, 'real'), keysPath())
  const file = path.join(folder, 'away')
  /** Whether somebody else sits there. */
  return { folder, away: is => (is ? writeFileSync(file, '') : rmSync(file, { force: true })) }
}
