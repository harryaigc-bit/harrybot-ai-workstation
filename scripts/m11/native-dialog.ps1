param([Parameter(Mandatory=$true)][string]$Title, [Parameter(Mandatory=$true)][string]$SelectedPath)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$m11Deadline=[DateTime]::UtcNow.AddSeconds(25)
$m11Root=[System.Windows.Automation.AutomationElement]::RootElement
$m11Condition=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $Title)
$m11Dialog=$null
while ([DateTime]::UtcNow -lt $m11Deadline -and $null -eq $m11Dialog) {
  $m11Dialog=$m11Root.FindFirst([System.Windows.Automation.TreeScope]::Children, $m11Condition)
  if ($null -eq $m11Dialog) { Start-Sleep -Milliseconds 150 }
}
if ($null -eq $m11Dialog) { throw "Actual native dialog not found: $Title" }
$m11Allowed=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../.tmp/m11/electron-runtime')).Path+[IO.Path]::DirectorySeparatorChar
if (-not [IO.Path]::GetFullPath($SelectedPath).StartsWith($m11Allowed, [StringComparison]::OrdinalIgnoreCase)) { throw 'Native selection must be inside the isolated M11 fixture.' }
# The actual Windows common-dialog controls expose Pane, not Value/Invoke patterns here.
# Use their real HWND controls, without replacing Electron dialog APIs or responses.
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class M11NativeDialog {
  [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr parent, int id);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int count);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr window, int message, IntPtr wParam, string value);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, int message, IntPtr wParam, IntPtr lParam);
  static IntPtr Edit(IntPtr parent, int depth) {
    if (parent == IntPtr.Zero || depth > 8) return IntPtr.Zero;
    var name = new StringBuilder(256); GetClassName(parent, name, name.Capacity);
    if (name.ToString() == "Edit") return parent;
    for (var child=FindWindowEx(parent, IntPtr.Zero, null, null); child != IntPtr.Zero; child=FindWindowEx(parent, child, null, null)) {
      var found=Edit(child, depth+1); if (found != IntPtr.Zero) return found;
    }
    return IntPtr.Zero;
  }
  public static void Choose(IntPtr dialog, string path) {
    var field=Edit(GetDlgItem(dialog, 1148), 0);
    if (field == IntPtr.Zero) field=Edit(GetDlgItem(dialog, 1152), 0);
    var button=GetDlgItem(dialog, 1);
    if (field == IntPtr.Zero || button == IntPtr.Zero) throw new Exception("Actual filename/confirmation HWND missing.");
    SendMessage(field, 12, IntPtr.Zero, path);
    if (!PostMessage(button, 0x00F5, IntPtr.Zero, IntPtr.Zero)) throw new Exception("Actual confirmation click failed.");
  }
}
'@
try { [M11NativeDialog]::Choose([IntPtr]$m11Dialog.Current.NativeWindowHandle, $SelectedPath) }
catch {
  $m11Controls=$m11Dialog.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
  $m11Controls | ForEach-Object { Write-Output ($_.Current.AutomationId+' '+$_.Current.ControlType.ProgrammaticName+' '+$_.Current.Name) }
  throw
}
Write-Output ('Native dialog confirmed: '+$Title)
