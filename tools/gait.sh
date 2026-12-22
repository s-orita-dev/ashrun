#!/bin/sh
# 走りを横から4コマずつ撮る。上段=重い走り 下段=軽い走り
set --
for g in heavy light; do for i in 0 1 2 3; do
  p=$(node -e "console.log(0.2+$i*0.17)")
  set -- "$@" "w_${g}_$i={\"area\":0,\"until\":\"r.s>5\",\"plus\":$p,\"gear\":\"$g\",\"beside\":[3.1,1.25,-0.5]}"
done; done
node tools/shoot.mjs shots --size=480x640 "$@"
node tools/montage.mjs shots/n4.png 4 480 640 shots/w_heavy_*.png shots/w_light_*.png
