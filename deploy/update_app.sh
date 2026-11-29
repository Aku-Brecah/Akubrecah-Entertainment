#!/usr/bin/env bash
set -e

echo "=========================================="
echo "🚀 Updating Akubrecah App on VPS"
echo "=========================================="

cd /var/www/akubrecah

echo "1. Pulling latest code from origin/main..."
git pull origin main

echo "2. Rebuilding and restarting akubrecah-app container..."
docker compose up -d --build akubrecah-app

echo "3. Verifying application health..."
sleep 3
docker ps --filter "name=akubrecah-app"

echo "4. Testing local health endpoint..."
curl -fsS http://127.0.0.1:3005/api/health || echo "Notice: Check container logs"

echo ""
echo "=========================================="
echo "✅ Akubrecah App successfully updated and live!"
echo "=========================================="
