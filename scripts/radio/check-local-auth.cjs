// No purchases or customer sessions are created; probes use short operator proofs.
const {createHmac,randomBytes}=require("node:crypto");
const assert=require("node:assert/strict");
const endpoint="http://127.0.0.1:8080/api/radio/icecast/auth";
function token(extra={}) {
  const data={accessMode:"platform-member",stationSlug:"bb-kigali-fm",mount:"/live.mp3",
    nonce:randomBytes(16).toString("hex"),expiresAt:Date.now()+90000,
    proofExpiresAt:Date.now()+45000,...extra};
  const payload=Buffer.from(JSON.stringify(data)).toString("base64url");
  return payload+"."+createHmac("sha256",process.env.SESSION_SECRET).update("icecast:"+payload).digest("hex");
}
async function check(proof,continuation=false) {
  const res=await fetch(endpoint+(continuation?"?continuation=true":""),{
    method:"POST",body:new URLSearchParams({action:"listener_add",user:"monetix",mount:"/live.mp3",pass:proof})});
  return res.status;
}
(async()=>{
  const p=token();
  assert.equal(await check(p),200,"first admission");
  assert.equal(await check(p),403,"replay denied");
  assert.equal(await check(p,true),200,"admitted connection recheck");
  assert.equal(await check(token({expiresAt:Date.now()-1}),true),403,"expired entitlement");
  const old=token({proofExpiresAt:Date.now()-1000});
  assert.equal(await check(old),403,"old admission ticket denied");
  assert.equal(await check(old,true),200,"continuation does not artificially expire");
  assert.equal(await check(p.slice(0,-1)+"x",true),403,"tampered proof");
  assert.equal(await check(token({accessMode:undefined,sessionId:"00000000-0000-4000-8000-000000000001",purchaseId:"00000000-0000-4000-8000-000000000002"}),true),403,"nonexistent paid session");
  assert.equal(await check(token({monetixUserId:"00000000-0000-4000-8000-000000000001"}),true),403,"missing member pass");
  console.log("9 radio authorization checks passed; no purchases made");
})();
