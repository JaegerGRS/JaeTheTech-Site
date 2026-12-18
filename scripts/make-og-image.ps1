<#
.SYNOPSIS
  Generates the share image and icon PNGs for the site root.
.DESCRIPTION
  Writes og-image.png (1200x630), apple-touch-icon.png (180x180) and
  favicon-32.png using the brand colours and lightning-bolt mark from favicon.svg.
  Uses System.Drawing only; no network access.
  Run from the repo root:
    powershell -ExecutionPolicy Bypass -File scripts\make-og-image.ps1
#>
[CmdletBinding()]
param(
    [string]$OutDir = '',
    [string]$SiteName = 'JaeTheTech',
    [string]$Tagline = 'Tech, hardware, security and games',
    [string]$Domain = 'jaethetech.com'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$script:Bg      = [System.Drawing.ColorTranslator]::FromHtml('#0a0a0b')
$script:Accent1 = [System.Drawing.ColorTranslator]::FromHtml('#a855f7')
$script:Accent2 = [System.Drawing.ColorTranslator]::FromHtml('#22d3ee')
$script:Ink     = [System.Drawing.ColorTranslator]::FromHtml('#fafafa')
$script:Muted   = [System.Drawing.ColorTranslator]::FromHtml('#a1a1aa')

# Bolt polygon from favicon.svg on a 512 grid. Bounding box: x 160..360, y 80..432.
$script:BoltPts = @(@(280, 80), @(160, 280), @(240, 280), @(200, 432), @(360, 232), @(280, 232))

function New-Canvas {
    param([int]$Width, [int]$Height)
    $bmp = New-Object System.Drawing.Bitmap -ArgumentList $Width, $Height, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.Clear($script:Bg)
    return [pscustomobject]@{ Bitmap = $bmp; Graphics = $g }
}

function Draw-Bolt {
    param($Graphics, [double]$Scale, [double]$CentreX, [double]$CentreY)
    # Map the bolt's bounding-box centre (260,256) onto CentreX/CentreY.
    $pts = New-Object 'System.Drawing.PointF[]' $script:BoltPts.Count
    for ($i = 0; $i -lt $script:BoltPts.Count; $i++) {
        $x = $CentreX + ($script:BoltPts[$i][0] - 260) * $Scale
        $y = $CentreY + ($script:BoltPts[$i][1] - 256) * $Scale
        $pts[$i] = New-Object System.Drawing.PointF -ArgumentList ([single]$x), ([single]$y)
    }
    $rect = New-Object System.Drawing.RectangleF -ArgumentList ([single]($CentreX - 100 * $Scale)), ([single]($CentreY - 176 * $Scale)), ([single](200 * $Scale)), ([single](352 * $Scale))
    $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush -ArgumentList $rect, $script:Accent1, $script:Accent2, ([single]45)
    $Graphics.FillPolygon($brush, $pts)
    $brush.Dispose()
}

function Save-Icon {
    param([int]$Size, [string]$Path)
    $c = New-Canvas -Width $Size -Height $Size
    Draw-Bolt -Graphics $c.Graphics -Scale (($Size * 0.62) / 352) -CentreX ($Size / 2) -CentreY ($Size / 2)
    $c.Graphics.Dispose()
    $c.Bitmap.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    $c.Bitmap.Dispose()
}

function Save-OgImage {
    param([string]$Path)
    $c = New-Canvas -Width 1200 -Height 630
    $g = $c.Graphics

    $barRect = New-Object System.Drawing.RectangleF -ArgumentList ([single]0), ([single]618), ([single]1200), ([single]12)
    $bar = New-Object System.Drawing.Drawing2D.LinearGradientBrush -ArgumentList $barRect, $script:Accent1, $script:Accent2, ([single]0)
    $g.FillRectangle($bar, $barRect)
    $bar.Dispose()

    Draw-Bolt -Graphics $g -Scale 0.95 -CentreX 260 -CentreY 315

    $fontName = New-Object System.Drawing.Font -ArgumentList 'Segoe UI', ([single]92), ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
    $fontTag  = New-Object System.Drawing.Font -ArgumentList 'Segoe UI', ([single]40), ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
    $fontUrl  = New-Object System.Drawing.Font -ArgumentList 'Segoe UI', ([single]34), ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
    $brushInk = New-Object System.Drawing.SolidBrush -ArgumentList $script:Ink
    $brushMuted = New-Object System.Drawing.SolidBrush -ArgumentList $script:Muted
    $brushAccent = New-Object System.Drawing.SolidBrush -ArgumentList $script:Accent2

    $g.DrawString($SiteName, $fontName, $brushInk, [single]455, [single]200)
    $g.DrawString($Tagline, $fontTag, $brushMuted, [single]460, [single]318)
    $g.DrawString($Domain, $fontUrl, $brushAccent, [single]460, [single]420)

    $fontName.Dispose(); $fontTag.Dispose(); $fontUrl.Dispose()
    $brushInk.Dispose(); $brushMuted.Dispose(); $brushAccent.Dispose()
    $g.Dispose()
    $c.Bitmap.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    $c.Bitmap.Dispose()
}

if (-not $OutDir) { $OutDir = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) '..' }
$root = (Resolve-Path -LiteralPath $OutDir).Path
Save-OgImage -Path (Join-Path $root 'og-image.png')
Save-Icon -Size 180 -Path (Join-Path $root 'apple-touch-icon.png')
Save-Icon -Size 32 -Path (Join-Path $root 'favicon-32.png')
Get-ChildItem -LiteralPath $root -Filter '*.png' | Where-Object { $_.Name -in 'og-image.png', 'apple-touch-icon.png', 'favicon-32.png' } | ForEach-Object { '{0}  {1}' -f $_.FullName, $_.Length }
