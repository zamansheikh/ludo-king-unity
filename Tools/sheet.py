import sys
from PIL import Image
names=sys.argv[2:]; out=sys.argv[1]
ims=[Image.open('Temp/UiSnapshots/'+n+'.png') for n in names]
w,h=ims[0].size; o=Image.new('RGB',(w*len(ims),h))
for i,im in enumerate(ims): o.paste(im,(i*w,0))
o.save('Temp/UiSnapshots/'+out+'.png')
