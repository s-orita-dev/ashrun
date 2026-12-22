#!/bin/sh
# 強敵の三つの攻撃を連続撮影する。使い方: sh tools/film.sh <出力先> <区域> [ポート]
A='"at":[2,1.5,1,0.7,0.45,0.2,0,-0.3]'
set -- "$1" "$2" "${3:-5199}"
node tools/film.mjs "$1" "--port=$3" "h$2={\"area\":$2,\"strike\":\"high\",\"nth\":2,$A}" "l$2={\"area\":$2,\"strike\":\"low\",\"nth\":2,$A}" "s$2={\"area\":$2,\"strike\":\"slam\",\"nth\":2,$A}"
