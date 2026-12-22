import { chromium } from "playwright";
const errors=[]; const b=await chromium.launch({channel:"chrome",headless:false,args:["--window-position=-2400,0","--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream","--use-file-for-fake-audio-capture=tests/fixtures/mic.wav","--autoplay-policy=no-user-gesture-required"]});
const ctx=await b.newContext({viewport:{width:1440,height:900},permissions:["camera","microphone"]}); const p=await ctx.newPage();
p.on("pageerror",e=>errors.push("pageerror: "+e.message)); p.on("console",m=>{if(m.type()==="error")errors.push(m.text().slice(0,200))}); p.on("dialog",d=>d.accept());
await p.goto("http://localhost:3000"); await p.getByRole("button",{name:"Grill my resume →"}).click();
await p.route("**/api/claims",r=>r.fulfill({json:{claims:[{id:"c1",text:"Built CampusEats",category:"project"}]}})); await p.route("**/api/turn",r=>r.fulfill({json:{action:"question",question:"Hi, I am Grill. Walk me through how you designed the backend for CampusEats, which routes you built, how orders reached the database, how the canteen dashboard got updates in real time, and what broke during the first lunch rush when three hundred students used it at once."}})); await p.getByRole("button",{name:/Use Aarav/}).click(); await p.getByRole("button",{name:"Grill me →"}).click();
await p.getByText("Ready to get grilled?").waitFor({timeout:90000});
const t0=Date.now(); await p.getByText("Interviewer voice ready").waitFor({timeout:240000}); console.log("voice ready (cached):",((Date.now()-t0)/1000).toFixed(1)+"s");
await p.getByRole("button",{name:"Join now"}).click();
const start=Date.now(); const seen=[]; let last="";
while(Date.now()-start<40000){ const st=await p.locator(".mstatus").innerText().catch(()=>""); if(st!==last){seen.push(((Date.now()-start)/1000).toFixed(1)+"s "+st); last=st;} await p.waitForTimeout(150); }
console.log(seen.join("\n"));
console.log("captions:", (await p.locator(".mcaptions").innerText().catch(()=>"")).replace(/\n/g," ").slice(0,160));
console.log("ERRORS:", errors.length?errors.join("\n"):"none"); await b.close();
