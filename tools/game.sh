#!/bin/sh
# 遊んでいる画角で代表的な場面を撮る
node tools/shoot.mjs shots --size=1600x900 \
 'g1={"area":0,"until":"r.s>60","plus":0.2,"seed":5}' \
 'g2={"area":0,"until":"r.foes.length&&r.foes.some(f=>f.spec.s>r.s&&f.spec.s-r.s<6)","seed":5}' \
 'g3={"area":0,"until":"r.boss&&r.boss.queue[0]&&r.boss.mode===\"fight\"&&r.boss.queue[0].contactAt-r.beat<0.6","seed":5}' \
 'g4={"area":0,"until":"r.act===\"jump\"&&r.actT>0.25","seed":5}'
node tools/montage.mjs shots/n3.png 2 960 540 shots/g1.png shots/g2.png shots/g3.png shots/g4.png
