Set shell = CreateObject("WScript.Shell")
Set fileSystem = CreateObject("Scripting.FileSystemObject")

projectPath = fileSystem.GetParentFolderName(WScript.ScriptFullName)
batchPath = projectPath & "\iniciar.bat"

If Not fileSystem.FileExists(batchPath) Then
    MsgBox "No se encontro iniciar.bat:" & vbCrLf & batchPath, vbCritical, "Examinator"
    WScript.Quit 1
End If

shell.CurrentDirectory = projectPath
command = Chr(34) & shell.ExpandEnvironmentStrings("%ComSpec%") & Chr(34) & " /c call " & Chr(34) & batchPath & Chr(34)
shell.Run command, 1, False
