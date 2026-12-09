"""Tiny PNG decoder (8-bit RGB/RGBA, no PIL) for luminance checks on 3D screenshots."""
import zlib,struct
def decode(png:bytes):
 assert png[:8]==b'\x89PNG\r\n\x1a\n';i=8;w=h=0;ct=0;idat=b''
 while i<len(png):
  n=struct.unpack('>I',png[i:i+4])[0];t=png[i+4:i+8];d=png[i+8:i+8+n];i+=12+n
  if t==b'IHDR':w,h,bd,ct=struct.unpack('>IIBB',d[:10]);assert bd==8 and ct in(2,6)
  elif t==b'IDAT':idat+=d
  elif t==b'IEND':break
 bpp=3 if ct==2 else 4;raw=zlib.decompress(idat);stride=w*bpp;out=bytearray(h*stride);prev=bytearray(stride);p=0
 for y in range(h):
  f=raw[p];p+=1;line=bytearray(raw[p:p+stride]);p+=stride
  for x in range(stride):
   a=line[x-bpp] if x>=bpp else 0;b=prev[x];c=prev[x-bpp] if x>=bpp else 0
   if f==1:line[x]=(line[x]+a)&255
   elif f==2:line[x]=(line[x]+b)&255
   elif f==3:line[x]=(line[x]+((a+b)>>1))&255
   elif f==4:pa=abs(b-c);pb=abs(a-c);pc=abs(a+b-2*c);pr=a if pa<=pb and pa<=pc else (b if pb<=pc else c);line[x]=(line[x]+pr)&255
  out[y*stride:(y+1)*stride]=line;prev=line
 return w,h,bpp,bytes(out)
def luma_stats(png:bytes):
 """mean and 10th percentile of Rec.709 luma (0–255) over the image"""
 w,h,bpp,px=decode(png);ls=sorted(int(.2126*px[i]+.7152*px[i+1]+.0722*px[i+2]) for i in range(0,len(px),bpp*2))
 return sum(ls)/len(ls),ls[len(ls)//10]
