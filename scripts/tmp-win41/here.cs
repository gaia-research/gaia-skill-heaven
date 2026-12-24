// A stand-in node.exe that only writes a marker file.
using System; using System.IO; using System.Diagnostics; using System.Threading;
class P { static int Main() {
  string dir = Environment.GetEnvironmentVariable("PROBE_DIR");
  if (dir == null) return 0;
  var me = Process.GetCurrentProcess();
  string f = Path.Combine(dir, "here-" + me.Id + ".req");
  Func<string,string> q = s => "\"" + s.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";
  File.WriteAllText(f + ".tmp", "{\"kind\":\"here\",\"pid\":" + me.Id + ",\"execPath\":" + q(me.MainModule.FileName) + ",\"commandLine\":" + q(Environment.CommandLine) + ",\"cwd\":" + q(Environment.CurrentDirectory) + "}");
  File.Move(f + ".tmp", f);
  for (int i = 0; i < 200 && !File.Exists(f + ".ack"); i++) Thread.Sleep(20);
  Console.Write("LINE-HERE"); return 0; } }
