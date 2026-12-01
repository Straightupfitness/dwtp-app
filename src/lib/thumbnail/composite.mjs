import path from 'path';
import {createCanvas,loadImage,GlobalFonts} from '@napi-rs/canvas';
GlobalFonts.registerFromPath(path.join(process.cwd(),'thumbnail-assets/Teko-600.woff'),'RTTTeko');
const W=1280,H=720;
function rr(x,c,l,t,w,h,r){x.beginPath();x.moveTo(l+r,t);x.arcTo(l+w,t,l+w,t+h,r);x.arcTo(l+w,t+h,l,t+h,r);x.arcTo(l,t+h,l,t,r);x.arcTo(l,t,l+w,t,r);x.closePath();}
// parse "*12* STEPS TO GET LEAN" -> segments; *x* = orange, larger
function segs(line){return line.split('*').map((s,i)=>({s,hl:i%2===1})).filter(o=>o.s.length);}
export async function composite({background,title,date,strike=false}){
  const c=createCanvas(W,H),x=c.getContext('2d');
  // background: cover-crop to 16:9
  const bg=await loadImage(background); const s=Math.max(W/bg.width,H/bg.height);
  const bw=bg.width*s,bh=bg.height*s; x.drawImage(bg,(W-bw)/2,(H-bh)/2,bw,bh);
  // wordmark + LIVE (top-left)
  const wm=await loadImage(path.join(process.cwd(),'thumbnail-assets/wordmark_live.png')); x.drawImage(wm,30,30);
  // calendar (top-right)
  const L=1000,T=38,CW=262,CH=165;
  x.save();x.shadowColor='rgba(0,0,0,.45)';x.shadowBlur=12;x.fillStyle='#e9e1d6';rr(x,0,L,T,CW,CH,10);x.fill();x.restore();
  x.save();rr(x,0,L,T,CW,CH,10);x.clip();
  x.fillStyle='rgba(240,232,220,.92)';x.fillRect(L,T,CW,CH);
  x.fillStyle='#d9a441';x.fillRect(L,T,CW,36);
  x.fillStyle='#3a2a2c';x.fillRect(L,T+36,CW,4);
  // scalloped top
  x.fillStyle='rgba(0,0,0,0)';x.restore();
  x.save();rr(x,0,L,T,CW,CH,10);x.lineWidth=3;x.strokeStyle='#4b3a3d';x.stroke();x.restore();
  x.fillStyle='#d9a441';for(let i=0;i<5;i++){}
  x.fillStyle='#4a3a40';x.textAlign='center';x.textBaseline='alphabetic';
  let fs=110;x.font=`${fs}px RTTTeko`;while(x.measureText(date).width>CW-30)fs-=2,x.font=`${fs}px RTTTeko`;
  x.fillText(date,L+CW/2,T+40+(CH-40)/2+fs*0.28);
  // title box (left)
  const lines=title.split('\n'); let size=128; const maxW=1180;
  const measure=(sz)=>lines.map(l=>segs(l).reduce((w,g)=>{x.font=`${g.hl?sz*1.35:sz}px RTTTeko`;return w+x.measureText(g.s).width;},0));
  while(Math.max(...measure(size))>maxW-40&&size>60)size-=4;
  const widths=measure(size),lh=size*0.95,boxW=Math.max(...widths)+50,boxH=lh*lines.length+30;
  const bx=45,by=Math.min(300,H-boxH-175);
  x.fillStyle='rgba(20,20,20,.62)';x.fillRect(bx,by,boxW,boxH);
  x.textAlign='left';x.textBaseline='alphabetic';
  lines.forEach((l,i)=>{let px=bx+25;const base=by+15+lh*(i+1)-lh*0.12;
    for(const g of segs(l)){x.font=`${g.hl?size*1.35:size}px RTTTeko`;x.fillStyle=g.hl?'#ff9406':'#ffffff';x.fillText(g.s,px,base);px+=x.measureText(g.s).width;}});
  if(strike){x.strokeStyle='#ff1a1a';x.lineWidth=22;x.lineCap='round';x.beginPath();x.moveTo(bx+40,by-20);x.lineTo(bx+boxW-40,by+boxH+20);x.moveTo(bx+boxW*0.55,by-30);x.lineTo(bx+boxW*0.2,by+boxH+40);x.stroke();}
  // logo (bottom-left)
  const lg=await loadImage(path.join(process.cwd(),'thumbnail-assets/logo_white.png')); const lw=240,lhh=lg.height*(lw/lg.width); x.drawImage(lg,38,H-lhh-40,lw,lhh);
  return c.toBuffer('image/png');
}
