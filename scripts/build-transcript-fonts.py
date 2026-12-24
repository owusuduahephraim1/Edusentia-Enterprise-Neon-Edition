from fontTools import subset
from fontTools.ttLib import TTFont
import io,base64,json,zlib
f={}
for tag,t in zip(['R','B','S'],['Sans-Regular','Sans-Bold','Serif-Bold']):
 font=TTFont('/usr/share/fonts/truetype/liberation/Liberation'+t+'.ttf')
 opt=subset.Options();opt.hinting=False;opt.layout_features=[];opt.name_IDs=[0,1,2,4,6,13,14]
 s=subset.Subsetter(options=opt)
 s.populate(unicodes=list(range(32,592))+list(range(768,880))+list(range(0x1e00,0x1f00))+list(range(0x2000,0x2040))+[0x20b5,0x20ac,0x2116,0x2212,0x251,0x254,0x25b,0x263,0x272,0x28b,0x28a,0x259,0x24d,0x29a,0x292])
 s.subset(font)
 for r in font['name'].names:
  if r.nameID in [1,4,6]: r.string=('EduRecord'+tag).encode(r.getEncoding())
 b=io.BytesIO();font.save(b)
 m=font.getBestCmap();f[tag]=dict(bytes=base64.b64encode(zlib.compress(b.getvalue(),9)).decode(),length=len(b.getvalue()),glyphs={str(k):[font.getGlyphID(v),round(font['hmtx'][v][0]*1000/font['head'].unitsPerEm)] for k,v in m.items()})
 print(tag,len(b.getvalue()),len(m),'missing',set('ƆɔƐɛŊŋƔɣƲʋƑƒ')-set(map(chr,m)))
open('frontend/assets/transcript/fonts-v1.json','w').write(json.dumps(f,separators=(',',':')))
