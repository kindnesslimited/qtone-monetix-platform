// Owner-authorized short-lived operational probe; does not create a purchase.
const {createHmac, randomBytes}=require("node:crypto");
function proof() {
  const payload=Buffer.from(JSON.stringify({accessMode:"platform-member",
    stationSlug:"bb-kigali-fm",mount:"/live.mp3",nonce:randomBytes(16).toString("hex"),
    expiresAt:Date.now()+90_000,proofExpiresAt:Date.now()+45_000})).toString("base64url");
  return `${payload}.${createHmac("sha256",process.env.SESSION_SECRET).update(`icecast:${payload}`).digest("hex")}`;
}
(async()=>{
  const token=proof();
  const res=await fetch("https://monetix.it/api/radio/icecast/auth",{
    method:"POST",body:new URLSearchParams({action:"listener_add",mount:"/live.mp3",user:"monetix",pass:token})});
  console.log("Production admission callback:",res.status,res.headers.get("icecast-auth-user")==="1"?"accepted":"denied");
  if(res.status!==200) process.exitCode=1;
  if (process.argv.includes("--origin") && res.status===200) {
    const p=proof();
    for (let n=0;n<2;n++){
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),5000);
      try {
        const audio=await fetch("http://185.198.244.241:8000/live.mp3",{
          headers:{Authorization:"Basic "+Buffer.from("monetix:"+p).toString("base64")},signal:controller.signal});
        console.log(n===0?"Authorized origin":"Replayed proof",audio.status);
        if(audio.status!==(n===0?200:401)&&!(n===1&&audio.status===403)) process.exitCode=1;
        await audio.body?.cancel();
      } finally {clearTimeout(timer);controller.abort();}
    }
  }
})();
