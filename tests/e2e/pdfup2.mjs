import { chromium } from "playwright";
const errors=[]; const b=await chromium.launch({channel:"chrome"}); const p=await b.newPage({viewport:{width:1440,height:900}});
p.on("pageerror",e=>errors.push("pageerror: "+e.message)); p.on("console",m=>{if(m.type()==="error")errors.push("console: "+m.text().slice(0,300))});
await p.goto("http://localhost:3000"); await p.getByRole("button",{name:"Grill my resume →"}).click();
for (const f of ["tests/fixtures/resume.pdf","tests/fixtures/scanned.pdf"]) {
  if (await p.locator(".paper-foot .link").count()) await p.locator(".paper-foot .link").click();
  const t0=Date.now(); await p.locator('input[type=file]').setInputFiles(f);
  await p.waitForFunction(()=>{const t=document.querySelector(".paper-text"); return (t&&t.value.length>50)||document.querySelector(".error");},null,{timeout:120000});
  const txt=await p.locator(".paper-text").inputValue().catch(()=>"");
  console.log(f.split("/").pop(), `${((Date.now()-t0)/1000).toFixed(1)}s`, "| chars:", txt.length, "| error:", await p.locator(".error").count()?await p.locator(".error").innerText():"none");
}
console.log("ERRORS:", errors.length?errors.join("\n"):"none"); await b.close();
