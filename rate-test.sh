#!/usr/bin/env zsh
API_KEY="${API_KEY:-dev-secret-key}"
URL="${1:-http://localhost:3001/tasks}"

for i in {1..65}; do
  code=$(curl -s -o /dev/null -w "%{http_code}" -H "x-api-key: $API_KEY" "$URL")
  echo "Request #$i -> HTTP $code"
  if [ "$code" = "429" ]; then
    break
  fi
done
