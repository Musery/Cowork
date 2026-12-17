' Silent launcher: starts backend + Edge app window, no console window shown
Dim sh
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.Run "node launcher.js", 0, False
