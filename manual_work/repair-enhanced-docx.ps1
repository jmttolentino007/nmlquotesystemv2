$ErrorActionPreference = 'Stop'
$source = (Resolve-Path "$PSScriptRoot\..\public\NMLPhil_Staff_Manual_v2_enhanced.docx").Path
$repaired = Join-Path (Split-Path $source) 'NMLPhil_Staff_Manual_v2_enhanced_repaired.docx'
$word = $null
$document = $null

try {
    $word = New-Object -ComObject Word.Application
    $word.Visible = $false
    $word.DisplayAlerts = 0
    $document = $word.Documents.Open($source, $false, $false)
    $document.SaveAs2($repaired, 16)
    $document.Close(0)
    $document = $null
    Write-Output $repaired
}
finally {
    if ($document) { $document.Close(0) }
    if ($word) { $word.Quit() }
    if ($document) { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($document) }
    if ($word) { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word) }
    [GC]::Collect()
    [GC]::WaitForPendingFinalizers()
}
