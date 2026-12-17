' Cowork 静默启动：调用统一入口（构建+起服务+开窗口），不显示控制台
Dim sh, fso, dir
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = fso.GetParentFolderName(dir)
sh.Run "node scripts/cowork.js start", 0, False
