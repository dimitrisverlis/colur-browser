# A small program with a field for a name and one for a password, on the screen that somebody looks at, for keys-typing.test.mjs. It writes down
# what stands in both fields, and only that.
# Usage: typing.ps1 -Out <file.json>
param([Parameter(Mandatory)][string]$Out)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object System.Windows.Forms.Form -Property @{ Text = 'A window for a test'; Width = 420; Height = 260; StartPosition = 'CenterScreen'; TopMost = $true }
$name = New-Object System.Windows.Forms.TextBox -Property @{ Left = 30; Top = 40; Width = 340; TabIndex = 0 }
$word = New-Object System.Windows.Forms.TextBox -Property @{ Left = 30; Top = 90; Width = 340; TabIndex = 1; UseSystemPasswordChar = $true }
$write = { [IO.File]::WriteAllText($Out, (ConvertTo-Json -Compress @{ name = $name.Text; word = $word.Text; at = $form.ActiveControl.TabIndex })) }
$name.Add_TextChanged($write); $word.Add_TextChanged($write); $name.Add_GotFocus($write); $word.Add_GotFocus($write)
$form.Controls.AddRange(@($name, $word))
$form.Add_Shown({ $form.Activate(); $name.Focus(); & $write })
[void]$form.ShowDialog()
