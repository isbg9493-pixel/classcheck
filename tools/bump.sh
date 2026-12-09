#!/bin/sh
# 버전 올리기: sh tools/bump.sh  →  모든 html 의 ?v=날짜글자 를 한꺼번에 다음 값으로 (오늘 처음이면 a, 그다음 b, c…)
# GitHub Pages 가 파일을 10분쯤 기억해서, js·css 를 고쳤으면 푸시 전에 꼭 한 번.
cd "$(dirname "$0")/.." || exit 1
cur=$(grep -o '?v=[0-9a-z]*' teacher.html | head -1 | cut -c4-)
day=$(date +%Y%m%d)
case "$cur" in
  "$day"*) l=$(printf '%s' "$cur" | cut -c9); next="$day$(printf '%s' "$l" | tr 'a-y' 'b-z')" ;;
  *) next="${day}a" ;;
esac
sed -i "s/?v=[0-9a-z]*/?v=$next/g" *.html
echo "버전 $cur → $next ($(grep -l "?v=$next" *.html | tr '\n' ' '))"
