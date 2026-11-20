const {createHmac,randomBytes}=require("node:crypto");
const seconds=Number(process.argv[2]||30);
const payload=Buffer.from(JSON.stringify({accessMode:"platform-member",stationSlug:"bb-kigali-fm",
mount:"/live.mp3",nonce:randomBytes(16).toString("hex"),expiresAt:Date.now()+(seconds+120)*1000,
proofExpiresAt:Date.now()+45000})).toString("base64url");
const proof=payload+"."+createHmac("sha256",process.env.SESSION_SECRET).update("icecast:"+payload).digest("hex");
(async()=>{
 const controller=new AbortController();
 const end=setTimeout(()=>controller.abort(),seconds*1000);
 const started=Date.now();let bytes=0,last=started,maxGap=0;
 try{
 const r=await fetch("https://185.198.244.241/stream/bb-kigali-fm?proof="+encodeURIComponent(proof),{signal:controller.signal});
 console.log({status:r.status,type:r.headers.get("content-type")});
 if(!r.ok)throw Error("Stream denied");
 for await(const chunk of r.body){const now=Date.now();maxGap=Math.max(maxGap,now-last);last=now;bytes+=chunk.length;}
 console.log({endedEarly:true,elapsedSeconds:(Date.now()-started)/1000,bytes,maxGapMs:maxGap});process.exitCode=1;
 }catch(e){if(e.name==="AbortError"&&bytes>0){
   maxGap=Math.max(maxGap,Date.now()-last);
   const continuous=maxGap<5000;
   console.log({completed:true,continuous,seconds,bytes,maxGapMs:maxGap});
   if(!continuous)process.exitCode=1;
 }else{console.log({failed:true,error:e.name,bytes,elapsedSeconds:(Date.now()-started)/1000});process.exitCode=1;}}
 finally{clearTimeout(end);}
})();
