# Builds a review packet for Claude: git changes + test output, secrets scrubbed, copied to clipboard.
# Usage (server must be running in another terminal):  .\review.ps1
Set-Location $PSScriptRoot
$sb = New-Object System.Text.StringBuilder

git add -N . 2>$null   # make new files show up in the diff (does not stage content)
[void]$sb.AppendLine('## git status'); [void]$sb.AppendLine(((git status --short) -join "`n"))

[void]$sb.AppendLine("`n## diff")
$diff = (git diff HEAD -- . ':(exclude)package-lock.json' ':(exclude)**/package-lock.json') -join "`n"
if ($diff.Length -gt 60000) { $diff = $diff.Substring(0, 60000) + "`n...[truncated, ask for specific files]" }
[void]$sb.AppendLine($diff)

[void]$sb.AppendLine("`n## test-ai.js output")
Push-Location server
$tests = (node test-ai.js 2>&1) -join "`n"
Pop-Location
[void]$sb.AppendLine($tests)

$text = $sb.ToString()
# scrub anything that looks like a secret
$text = [regex]::Replace($text, '(?im)^(\+?\s*[A-Z_]*(KEY|PASS|PASSWORD|SECRET|TOKEN)[A-Z_]*\s*=).*$', '$1[REDACTED]')
$text = [regex]::Replace($text, 'AIza[0-9A-Za-z_\-]{20,}|AQ\.[0-9A-Za-z_\-]{20,}|sk-[0-9A-Za-z_\-]{20,}', '[REDACTED]')

Set-Clipboard -Value $text
Write-Host "Review packet copied to clipboard ($($text.Length) chars). Paste it to Claude." -ForegroundColor Green
