param(
    [int]$Port = 5000
)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$srcDir = Join-Path $root "backend\src"
$buildDir = Join-Path $root "backend\build"

function Find-JavaTool([string]$ToolName) {
    $cmd = Get-Command $ToolName -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }

    $candidates = @()
    if ($env:JAVA_HOME) {
        $candidates += (Join-Path $env:JAVA_HOME "bin\$ToolName.exe")
    }
    $jdkSearchRoots = @(
        "$env:USERPROFILE\.jdks",
        "C:\Program Files\Java",
        "C:\Program Files\Eclipse Adoptium"
    )
    foreach ($base in $jdkSearchRoots) {
        if (Test-Path $base) {
            Get-ChildItem $base -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | ForEach-Object {
                $candidates += (Join-Path $_.FullName "bin\$ToolName.exe")
            }
        }
    }
    foreach ($c in $candidates) {
        if (Test-Path $c) { return $c }
    }
    throw "Could not find $ToolName. Please install Java JDK 17+ or set JAVA_HOME."
}

$javac = Find-JavaTool "javac"
$java = Find-JavaTool "java"

if (-not (Test-Path $buildDir)) {
    New-Item -ItemType Directory -Path $buildDir -Force | Out-Null
}

Write-Host "Compiling ParkEase backend..."
$javaFiles = Get-ChildItem $srcDir -Filter "*.java" | ForEach-Object { $_.FullName }
& $javac -d $buildDir @javaFiles
if ($LASTEXITCODE -ne 0) {
    throw "Backend compilation failed."
}

Write-Host "Starting ParkEase full-stack server on http://localhost:$Port/ ..."
& $java -cp $buildDir ParkEaseServer --port $Port --root $root --data (Join-Path $root "data")
