# Signs Claude Code in for AI Koorpu. The sign-in is saved in .claude-home inside this project.
$root = Split-Path -Parent $PSScriptRoot
$env:CLAUDE_CONFIG_DIR = Join-Path $root '.claude-home'
& (Join-Path $root 'node_modules\@anthropic-ai\claude-code\bin\claude.exe') auth login
Write-Host ''
& (Join-Path $root 'node_modules\@anthropic-ai\claude-code\bin\claude.exe') auth status
