#!/bin/sh
# 人物を近くから撮る
node tools/shoot.mjs shots --size=800x900 \
 'c1={"area":0,"until":"true","shot":"title","lineup":"hero","ry":3.5,"eye":[0.9,1.7,-1.4,0,1.0,-3.5]}' \
 'c2={"area":0,"until":"true","shot":"title","lineup":"hero","ry":0.5,"eye":[0.3,1.6,-1.7,0,1.05,-3.5]}' \
 'c3={"area":0,"until":"true","shot":"title","lineup":"thrall","ry":0.3,"eye":[0.3,1.5,-1.8,0,1.0,-3.5]}' \
 'c4={"area":0,"until":"true","shot":"title","lineup":"knight","ry":0.4,"eye":[0.4,1.9,-0.9,0,1.3,-3.5]}' \
 'c5={"area":0,"until":"true","shot":"title","lineup":"giant","ry":0.3,"eye":[0.8,2.6,0.6,0,2.4,-3.5]}' \
 'c6={"area":0,"until":"true","shot":"title","lineup":"hound","ry":0.9,"eye":[0.6,1.3,-1.2,0,0.9,-3.5]}'
node tools/montage.mjs shots/n2.png 3 640 720 shots/c1.png shots/c2.png shots/c3.png shots/c4.png shots/c5.png shots/c6.png
