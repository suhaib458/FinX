$path = "f:\finx_New"
$sizeBefore = (Get-ChildItem -Path $path -Recurse -Force -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum / 1MB

$deletedItems = @()

$dirNames = @("node_modules", ".cache", ".vite", ".parcel-cache", "dist", "build", "coverage", "tmp", "temp", "dist-server")

$dirsToDelete = Get-ChildItem -Path $path -Recurse -Force -Directory -ErrorAction SilentlyContinue | Where-Object { $dirNames -contains $_.Name } | Sort-Object -Property FullName -Descending

foreach ($dir in $dirsToDelete) {
    if (Test-Path $dir.FullName) {
        $deletedItems += "Directory: $($dir.FullName)"
        Remove-Item -Path $dir.FullName -Recurse -Force -ErrorAction SilentlyContinue
    }
}

$filesToDelete = Get-ChildItem -Path $path -Recurse -Force -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -like "*.log" -or $_.Name -eq ".DS_Store" -or $_.Name -eq "Thumbs.db" }

foreach ($file in $filesToDelete) {
    if (Test-Path $file.FullName) {
        $deletedItems += "File: $($file.FullName)"
        Remove-Item -Path $file.FullName -Force -ErrorAction SilentlyContinue
    }
}

$sizeAfter = (Get-ChildItem -Path $path -Recurse -Force -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum / 1MB

$report = @{
    SizeBeforeMB = [math]::Round($sizeBefore, 2)
    SizeAfterMB = [math]::Round($sizeAfter, 2)
    DeletedItems = $deletedItems
}
$report | ConvertTo-Json -Depth 5 | Out-File -FilePath "$path\clean_report.json" -Encoding utf8
Write-Output "Cleanup complete. Running npm install..."
npm install
Write-Output "npm install complete."
