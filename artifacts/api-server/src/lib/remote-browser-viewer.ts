import { MP4_MIME } from "./remote-browser-video";
import { VIDEO_MIME_TYPES } from "./remote-browser-capture";

export function renderVideoViewer(config: { sessionId: string; ticket: string; market: "qtone" | "monetix" }): string {
  const colors = config.market === "monetix"
    ? { surface: "#0b3526", raised: "#124936", deep: "#082b20" }
    : { surface: "#3b2318", raised: "#4a2e21", deep: "#2a180f" };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>Browse</title><style>
:root{color-scheme:dark;--surface:${colors.surface};--raised:${colors.raised};--deep:${colors.deep};--line:#ffffff38}
*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden;background:var(--surface);color:white;font:14px system-ui,-apple-system,sans-serif}
.app{height:100%;display:flex;flex-direction:column}.toolbar{display:flex;align-items:center;gap:5px;padding:6px;background:var(--deep)}
button{height:36px;min-width:34px;flex:none;border:1px solid var(--line);border-radius:9px;background:var(--raised);color:white;font:inherit;cursor:pointer}
form{display:flex;align-items:center;flex:1;min-width:0;height:38px;border:1px solid var(--line);border-radius:9px;background:var(--raised);padding:0 5px;gap:4px}
form input{width:100%;min-width:0;flex:1;height:100%;border:0;outline:0;background:transparent;color:white;font:inherit;font-size:16px}
form button{min-width:25px;border:0;background:transparent}.secure{font-size:12px}.tabs{display:flex;gap:4px;align-items:center;padding:3px 6px;background:var(--deep);overflow:auto;scrollbar-width:thin}
.tab{display:flex;align-items:center;flex:none;max-width:175px;border:1px solid var(--line);border-radius:8px;overflow:hidden}.tab[data-active=true]{background:var(--raised);border-color:white}
.tab button{border:0;border-radius:0;background:transparent;height:28px;min-width:22px;padding:0 7px}.tab .title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:135px;font-size:12px}
.screen{position:relative;flex:1;min-height:0;background:#101010;overflow:hidden;touch-action:none}
video{display:block;width:100%;height:100%;object-fit:contain;touch-action:none;pointer-events:none}
.hint{position:absolute;inset:auto 10px 12px;padding:7px 10px;background:var(--raised);border:1px solid var(--line);border-radius:8px;color:white;font-size:12px;text-align:center}
.hint:empty{display:none}.keyboard{position:fixed;width:1px;height:1px;opacity:.01;left:0;bottom:0;font-size:16px;border:0;padding:0}
#download{position:absolute;right:10px;top:10px;max-width:90%;overflow:hidden;text-overflow:ellipsis;padding:10px;background:var(--raised);color:white;border-radius:8px;font-weight:600}
#download[hidden]{display:none}.menu{position:absolute;z-index:2;right:6px;top:43px;display:flex;gap:5px;padding:6px;background:var(--deep);border:1px solid var(--line);border-radius:10px}.menu[hidden]{display:none}
.menu button{padding:0 10px}button:focus-visible,input:focus-visible,a:focus-visible{outline:2px solid white;outline-offset:2px}
@media(max-width:440px){.toolbar{gap:3px;padding:4px}.toolbar button{height:34px;min-width:30px}form{height:36px;padding:0 3px}.tab{max-width:145px}}
</style></head><body><main class="app">
<div class="toolbar">
<button id="back" aria-label="Back">‹</button><button id="forward" aria-label="Forward">›</button><button id="reload" aria-label="Refresh">↻</button>
<form id="address-form"><span class="secure" id="secure" aria-hidden="true">○</span><input id="address" aria-label="Address or search" autocomplete="off" autocapitalize="none" spellcheck="false"><button aria-label="Go" type="submit">→</button></form>
<button id="more" aria-label="Browser options" aria-expanded="false">⋯</button></div>
<div id="menu" class="menu" hidden><button id="typing">Keyboard</button><button id="sound" aria-pressed="false">Sound off</button><button id="clear">Clear data</button></div>
<div class="tabs" id="tabs" aria-label="Browser tabs"><button id="new-tab" aria-label="New tab">+</button></div>
<section class="screen" id="screen" aria-label="Live Chromium video">
<video id="video" autoplay muted playsinline disablepictureinpicture disableremoteplayback></video>
<a id="download" hidden download></a><div class="hint" id="hint" role="status">Connecting video…</div>
</section><textarea id="keyboard" class="keyboard" aria-label="Type into webpage" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea>
</main><script>
(()=>{
const sessionId=${JSON.stringify(config.sessionId)},ticket=${JSON.stringify(config.ticket)},types=${JSON.stringify([...VIDEO_MIME_TYPES, MP4_MIME])};
parent.postMessage({type:'qtone:browser-loaded',sessionId},location.origin);
const root='/api/qtone/social-browser/sessions/'+sessionId, video=document.getElementById('video'),area=document.getElementById('screen'),hint=document.getElementById('hint'),address=document.getElementById('address'),keyboard=document.getElementById('keyboard'),menu=document.getElementById('menu');
const Source=window.ManagedMediaSource||window.MediaSource, supported=Source?types.filter(t=>Source.isTypeSupported(t)):[];
let ws,source,buffer,objectUrl='',pending=[],pendingBytes=0,width=390,height=700,resizeTimer,reconnectTimer,ended=false,fields=[],pageError='';
const touches=new Map(),touchStarts=new Map(),downloads=new Map();
let motionFrame=0,latestMotion;
const send=value=>{if(ws&&ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(value));};
function flushMotion(){cancelAnimationFrame(motionFrame);motionFrame=0;if(latestMotion){send(latestMotion);latestMotion=undefined;}}
function move(value){latestMotion=value;if(!motionFrame)motionFrame=requestAnimationFrame(flushMotion);}
function show(message){hint.textContent=message;}
function play(){video.play().catch(e=>{if(e.name==='NotAllowedError'&&video.paused)show('Tap the screen to play video.');});}
function closeBrowser(){ended=true;const message=hint.textContent||'Browser disconnected. Try again to restore your saved logins.';show(message);parent.postMessage({type:'qtone:browser-ended',sessionId,message},location.origin);}
function drain(){
 if(!buffer||buffer.updating||!pending.length)return;
 try{
  if(buffer.buffered.length&&video.currentTime>12&&buffer.buffered.start(0)<video.currentTime-10){buffer.remove(0,video.currentTime-8);return;}
  const next=pending.shift();pendingBytes-=next.byteLength;buffer.appendBuffer(next);
 }catch(e){pending=[];pendingBytes=0;send({type:'restart-video'});}
}
function setupVideo(mime){
 pending=[];pendingBytes=0;buffer=undefined;
 if(objectUrl)URL.revokeObjectURL(objectUrl);
 const current=new Source();source=current;objectUrl=URL.createObjectURL(source);video.src=objectUrl;
 current.addEventListener('sourceopen',()=>{if(source!==current)return;try{const currentBuffer=current.addSourceBuffer(mime);buffer=currentBuffer;currentBuffer.addEventListener('updateend',()=>{if(buffer!==currentBuffer)return;drain();const n=buffer.buffered.length;if(n){const end=buffer.buffered.end(n-1);if(end-video.currentTime>1)video.currentTime=Math.max(buffer.buffered.start(n-1),end-.2);play();}});drain();}catch(e){show('This device cannot play the browser video format.');}});
}
function size(type='resize'){const r=area.getBoundingClientRect();if(r.width&&r.height)send({type,width:Math.round(r.width),height:Math.round(r.height),mobile:matchMedia('(pointer:coarse)').matches||/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||r.width<=600,pixelRatio:Math.min(3,devicePixelRatio||1),mimeTypes:supported});}
const observer=new ResizeObserver(()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>size(),300);});observer.observe(area);
const ping=setInterval(()=>send({type:'ping'}),45000);
function renderTabs(tabs){
 const row=document.getElementById('tabs'),add=document.getElementById('new-tab');
 row.querySelectorAll('.tab').forEach(el=>el.remove());
 for(const tab of tabs){const group=document.createElement('span');group.className='tab';group.dataset.active=String(tab.active);
 const select=document.createElement('button');select.className='title';select.textContent=tab.title||'New tab';select.setAttribute('aria-label','Select tab '+select.textContent);select.onclick=()=>send({type:'tab-select',id:tab.id});
 const close=document.createElement('button');close.textContent='×';close.setAttribute('aria-label','Close tab '+select.textContent);close.onclick=()=>send({type:'tab-close',id:tab.id});group.append(select,close);row.insertBefore(group,add);}
}
function connect(){
 if(!supported.length){show('Your browser does not support live video. Please use a current browser version.');return;}
 const url=new URL(root+'/ws',location.href);url.protocol=location.protocol==='https:'?'wss:':'ws:';
 ws=new WebSocket(url,['qtone-video',ticket]);ws.binaryType='arraybuffer';
 ws.onopen=()=>size('stream');
 ws.onmessage=e=>{
  if(typeof e.data==='string'){
   let m;try{m=JSON.parse(e.data);}catch{return;}
   if(m.type==='starting')show('Starting browser…');
   if(m.type==='session-failed'){show(m.message||'Browser could not start. Try again.');closeBrowser();return;}
   if(m.type==='video'){setupVideo(m.mimeType);show(pageError);}
   if(m.type==='state'){if(document.activeElement!==address)address.value=m.url||'';document.getElementById('secure').textContent=m.secure?'🔒':'○';width=m.width||width;height=m.height||height;if(m.tabs)renderTabs(m.tabs);pageError=m.error||'';show(pageError);}
   if(m.type==='focus'){keyboard.inputMode=m.inputMode||'text';keyboard.focus({preventScroll:true});}
   if(m.type==='inputs')fields=Array.isArray(m.fields)?m.fields:[];
   if(m.type==='dialog'){const message='Website dialog:\\n'+m.message;let accepted=false,value;if(m.kind==='alert'){alert(message);accepted=true;}else if(m.kind==='prompt'){value=prompt(message);accepted=value!==null;}else accepted=confirm(message);send({type:'dialog',id:m.id,accept:accepted,value});}
   if(m.type==='error')show(m.message||'Browser action failed.');
   if(m.type==='download'){const link=document.getElementById('download');link.textContent='Download '+m.name;link.href='#';link.onclick=e=>{e.preventDefault();send({type:'download',id:m.id});};link.hidden=false;}
   if(m.type==='download-start'){downloads.set(m.id,{name:m.name,chunks:[],bytes:0});}
   if(m.type==='download-chunk'){const file=downloads.get(m.id);if(file){const bytes=Uint8Array.from(atob(m.data),c=>c.charCodeAt(0));file.bytes+=bytes.length;if(file.bytes<=64*1024*1024)file.chunks.push(bytes);else{downloads.delete(m.id);show('This file is too large for an in-memory download.');}}}
   if(m.type==='download-end'){const file=downloads.get(m.id);if(file){downloads.delete(m.id);const url=URL.createObjectURL(new Blob(file.chunks,{type:'application/octet-stream'})),link=document.createElement('a');link.href=url;link.download=file.name||'download';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}}
   if(m.type==='download-failed'){downloads.delete(m.id);show(m.message||'Download failed.');}
  }else{pending.push(e.data);pendingBytes+=e.data.byteLength;if(pendingBytes>12000000){pending=[];pendingBytes=0;send({type:'restart-video'});}else drain();}
 };
 ws.onclose=e=>{if(ended)return;if(e.code===1000||e.code===1008){closeBrowser();return;}show('Reconnecting…');reconnectTimer=setTimeout(()=>location.reload(),1500);};
 ws.onerror=()=>show('Video connection interrupted. Reconnecting…');
}
document.getElementById('more').onclick=()=>{menu.hidden=!menu.hidden;document.getElementById('more').setAttribute('aria-expanded',String(!menu.hidden));};
document.getElementById('back').onclick=()=>send({type:'back'});document.getElementById('forward').onclick=()=>send({type:'forward'});document.getElementById('reload').onclick=()=>send({type:'reload'});
document.getElementById('new-tab').onclick=()=>send({type:'tab-open'});
document.getElementById('typing').onclick=()=>{menu.hidden=true;keyboard.focus({preventScroll:true});};
document.getElementById('sound').onclick=()=>{menu.hidden=true;video.muted=!video.muted;video.play().catch(()=>{});document.getElementById('sound').textContent=video.muted?'Sound off':'Sound on';document.getElementById('sound').setAttribute('aria-pressed',String(!video.muted));};
document.getElementById('clear').onclick=()=>{menu.hidden=true;if(confirm('Sign out of websites and clear this browser’s saved cookies and logins? Your QTONE/MONETIX account is unchanged.'))send({type:'clear-data'});};
document.getElementById('address-form').onsubmit=e=>{e.preventDefault();send({type:'navigate',value:address.value});address.blur();keyboard.blur();};
function point(e){const r=video.getBoundingClientRect(),w=video.videoWidth||width,h=video.videoHeight||height,s=Math.min(r.width/w,r.height/h),left=r.left+(r.width-w*s)/2,top=r.top+(r.height-h*s)/2;return{x:Math.max(0,Math.min(width,(e.clientX-left)/(w*s)*width)),y:Math.max(0,Math.min(height,(e.clientY-top)/(h*s)*height))};}
area.addEventListener('pointerdown',e=>{if(e.target.closest('a'))return;e.preventDefault();menu.hidden=true;document.getElementById('more').setAttribute('aria-expanded','false');video.play().catch(()=>{});area.setPointerCapture(e.pointerId);const p=point(e);if(e.pointerType==='touch'){if(touches.size>=5)return;flushMotion();touchStarts.set(e.pointerId,{x:e.clientX,y:e.clientY,moved:false});touches.set(e.pointerId,{...p,id:e.pointerId});send({type:'touch',action:'start',points:[...touches.values()]});}else send({type:'pointer',action:'down',...p,button:e.button});},{passive:false});
area.addEventListener('pointermove',e=>{if(!area.hasPointerCapture(e.pointerId))return;e.preventDefault();const p=point(e);if(e.pointerType==='touch'){if(!touches.has(e.pointerId))return;const start=touchStarts.get(e.pointerId);if(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>10&&!start.moved){start.moved=true;keyboard.blur();}touches.set(e.pointerId,{...p,id:e.pointerId});move({type:'touch',action:'move',points:[...touches.values()]});}else move({type:'pointer',action:'move',...p});},{passive:false});
function end(e){if(!area.hasPointerCapture(e.pointerId))return;e.preventDefault();flushMotion();const p=point(e);if(e.pointerType==='touch'){const start=touchStarts.get(e.pointerId),tap=e.type!=='pointercancel'&&start&&!start.moved&&touches.size===1;touchStarts.delete(e.pointerId);touches.delete(e.pointerId);send({type:'touch',action:e.type==='pointercancel'?'cancel':'end',points:[...touches.values()],focus:!!tap});const field=tap&&fields.find(f=>p.x>=f.x&&p.y>=f.y&&p.x<=f.x+f.width&&p.y<=f.y+f.height);if(field){keyboard.inputMode=field.inputMode||'text';keyboard.focus({preventScroll:true});}else if(tap)keyboard.blur();}else send({type:'pointer',action:'up',...p,button:e.button});area.releasePointerCapture(e.pointerId);}
area.addEventListener('pointerup',end,{passive:false});area.addEventListener('pointercancel',end,{passive:false});
area.addEventListener('wheel',e=>{e.preventDefault();send({type:e.ctrlKey?'zoom':'scroll',...point(e),deltaX:e.deltaX,deltaY:e.deltaY});},{passive:false});
function text(value){for(let i=0;i<Math.min(value.length,64000);i+=1000)send({type:'text',value:value.slice(i,i+1000)});}
document.addEventListener('keydown',e=>{if(e.target===address||e.target===keyboard||e.target.closest('button,a'))return;if(e.key.length===1||['Tab','Enter','Escape','Backspace','Delete','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','PageUp','PageDown',' '].includes(e.key)){e.preventDefault();send({type:'key',key:e.key,ctrl:e.ctrlKey,alt:e.altKey,shift:e.shiftKey,meta:e.metaKey});}});
keyboard.addEventListener('input',e=>{if(e.isComposing)return;if(keyboard.value){text(keyboard.value);keyboard.value='';}});
keyboard.addEventListener('beforeinput',e=>{const key=e.inputType==='deleteContentBackward'?'Backspace':e.inputType==='deleteContentForward'?'Delete':e.inputType==='insertLineBreak'?'Enter':null;if(key){e.preventDefault();send({type:'key',key});}});
keyboard.addEventListener('compositionend',()=>{if(keyboard.value){text(keyboard.value);keyboard.value='';}});
keyboard.addEventListener('keydown',e=>{if(!e.isComposing&&['Backspace','Enter','Tab','Escape','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();send({type:'key',key:e.key});}});
video.addEventListener('error',()=>show('This device could not decode the video stream.'));
video.addEventListener('playing',()=>{if(hint.textContent==='Tap the screen to play video.')show(pageError);});
video.addEventListener('loadeddata',()=>parent.postMessage({type:'qtone:browser-ready',sessionId},location.origin));
window.addEventListener('pagehide',()=>{ended=true;cancelAnimationFrame(motionFrame);clearTimeout(resizeTimer);clearTimeout(reconnectTimer);clearInterval(ping);observer.disconnect();ws?.close(1000,'Left browser');if(objectUrl)URL.revokeObjectURL(objectUrl);});
connect();
})();
</script></body></html>`;
}
