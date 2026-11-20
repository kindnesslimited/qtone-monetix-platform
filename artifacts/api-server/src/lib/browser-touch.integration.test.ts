import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { launchVideoBrowser } from "./remote-browser-capture";
import { renderVideoViewer } from "./remote-browser-viewer";

test("real Chromium touch events distinguish swipes from typing taps", {
  skip: process.env.RUN_BROWSER_INTEGRATION !== "1", timeout: 60000,
}, async () => {
  const stub = `<script>
    window.sent=[];
    window.WebSocket=class {static OPEN=1;readyState=1;
      constructor(){window.socket=this;setTimeout(()=>this.onopen?.(),0);}
      send(value){window.sent.push(JSON.parse(value));} close(){}
    };
  </script>`;
  const html = renderVideoViewer({sessionId:"test",ticket:"test",market:"qtone"}).replace("<script>",stub+"<script>");
  const server = createServer((_req,res)=>{res.setHeader("Content-Type","text/html");res.end(html);});
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  // Local fixture access is allowed only in this isolated test browser.
  const browser = await launchVideoBrowser("/repl/tools/bin/chromium",{width:390,height:700},()=>true);
  try {
    const page=browser.context.pages().find(p=>p!==browser.capturePage)!;
    await page.goto(`http://127.0.0.1:${(server.address() as {port:number}).port}`);
    const cdp=await browser.context.newCDPSession(page);
    await page.evaluate(()=>{
      (globalThis as any).socket.onmessage({data:JSON.stringify({type:"inputs",fields:[{x:0,y:0,width:390,height:700,inputMode:"text"}]})});
    });
    const touch=async(type:"touchStart"|"touchMove"|"touchEnd",y=300)=>
      cdp.send("Input.dispatchTouchEvent",{type,touchPoints:type==="touchEnd"?[]:[{x:195,y,id:1}]});
    await touch("touchStart",400);
    for(let i=0;i<40;i++)await touch("touchMove",400-i*4);
    await touch("touchEnd");
    await page.waitForTimeout(50);
    assert.equal(await page.evaluate(()=>(globalThis as any).document.activeElement?.id==="keyboard"),false);
    const swipe=await page.evaluate(()=>(globalThis as any).sent.filter((m:any)=>m.type==="touch"));
    assert.equal(swipe[0].action,"start");
    assert.ok(swipe.some((m:any)=>m.action==="move"));
    assert.equal(swipe.at(-1).action,"end");
    assert.equal(swipe.at(-1).focus,false);
    await touch("touchStart");
    await touch("touchEnd");
    assert.equal(await page.evaluate(()=>(globalThis as any).document.activeElement?.id==="keyboard"),true);
    await page.keyboard.insertText("mobile test");
    assert.ok(await page.evaluate(()=>(globalThis as any).sent.some((m:any)=>m.type==="text"&&m.value==="mobile test")));
  } finally {
    await browser.cleanup();
    await new Promise<void>(resolve=>server.close(()=>resolve()));
  }
});
