$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

$AiEnvPath = Join-Path $Root "ai-service\.env"
if (Test-Path $AiEnvPath) {
    $AiEnv = Get-Content $AiEnvPath -Raw
    if ($AiEnv -notmatch "GEMINI_API_KEY=\S+") {
        Write-Warning "GEMINI_API_KEY is empty in ai-service\.env. Add a valid key before running AI features (ALLOW_MOCK_AI=false)."
    }
}

Write-Host "Starting AI Service (http://localhost:8000)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$Root\ai-service'; .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000"

Write-Host "Starting Backend API (http://localhost:4000)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$Root\backend'; npm run dev"

Write-Host "Starting Frontend (http://localhost:5173)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$Root\frontend'; npm run dev"

Write-Host "All services launched. Open http://localhost:5173 once ready." -ForegroundColor Green
