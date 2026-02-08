#!/usr/bin/env bash

# Test script for Confluence Connector

echo "🧪 Testing Confluence Connector with RBAC"
echo "=========================================="
echo ""

# Check if server is running
echo "1. Checking if server is running..."
if curl -s http://localhost:3000/ > /dev/null; then
    echo "✅ Server is running"
else
    echo "❌ Server is not running. Start it with: npm run dev"
    exit 1
fi

echo ""
echo "2. Checking server status..."
curl -s http://localhost:3000/api/confluence/status | jq '.'

echo ""
echo "3. Testing anonymous search (should work for public content)..."
curl -s -X POST http://localhost:3000/api/confluence/search \
  -H "Content-Type: application/json" \
  -d '{"query": "test", "limit": 3}' | jq '.'

echo ""
echo "=========================================="
echo "To ingest a Confluence space, run:"
echo 'curl -X POST http://localhost:3000/api/confluence/ingest -H "Content-Type: application/json" -d '"'"'{"spaceKey": "YOUR_SPACE_KEY"}'"'"''
echo ""
echo "Make sure your .env file has:"
echo "- CONFLUENCE_DOMAIN"
echo "- CONFLUENCE_EMAIL"
echo "- CONFLUENCE_API_TOKEN"
echo "- OPENAI_API_KEY"
echo "- POSTGRES_URL"
