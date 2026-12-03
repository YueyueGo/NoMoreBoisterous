const fs=require('fs'),path=require('path'),zlib=require('zlib');
const {renderTrayIcon}=require('../electron/lib/tray-icon');
const {encodePNG}=require('../electron/lib/png');
function decode(png){let w=0,h=0,idat=[];let off=8;while(off<png.length){const len=png.readUInt32BE(off);const type=png.toString('ascii',off+4,off+8);const d=png.slice(off+8,off+8+len);if(type==='IHDR'){w=d.readUInt32BE(0);h=d.readUInt32BE(4);}if(type==='IDAT')idat.push(d);off+=12+len;}
const raw=zlib.inflateSync(Buffer.concat(idat));const out=new Uint8Array(w*h*4);const st=w*4+1;for(let y=0;y<h;y++)for(let x=0;x<w*4;x++)out[y*w*4+x]=raw[y*st+1+x];return{w,h,data:out};}
const cases=[];
for(const mode of ['icon','both','temp'])for(const size of [16,24,32,48])cases.push({mode,size,code:'PARTLY_CLOUDY_DAY',temp:-7});
const imgs=cases.map(c=>({...c,img:decode(renderTrayIcon({code:c.code,isDay:true,temp:c.temp,mode:c.mode,iconTheme:'auto',taskbarDark:true,size:c.size}))}));
const zoom=8,pad=10,cols=4,rows=Math.ceil(imgs.length/cols);
const cw=48*zoom+pad*2,ch=48*zoom+pad*2,W=cols*cw,H=rows*ch;
const data=new Uint8Array(W*H*4);for(let i=0;i<W*H;i++){data[i*4]=30;data[i*4+1]=34;data[i*4+2]=44;data[i*4+3]=255;}
imgs.forEach((t,i)=>{const cx=(i%cols)*cw,cy=Math.floor(i/cols)*ch,s=t.size*zoom,ox=cx+(cw-s)/2,oy=cy+(ch-s)/2;
for(let y=0;y<s;y++)for(let x=0;x<s;x++){const si=(Math.floor(y/zoom)*t.size+Math.floor(x/zoom))*4;const a=t.img.data[si+3]/255;if(!a)continue;const di=((oy+y)*W+(ox+x))*4;data[di]=t.img.data[si]*a+data[di]*(1-a);data[di+1]=t.img.data[si+1]*a+data[di+1]*(1-a);data[di+2]=t.img.data[si+2]*a+data[di+2]*(1-a);}});
fs.writeFileSync(path.join(__dirname,'..','build','zoom.png'),encodePNG(W,H,data));console.log('ok');
