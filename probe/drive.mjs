import { spawn } from "node:child_process";
const run = (mode, ms) => new Promise(r => { const c = spawn(process.execPath, [process.argv[2], "--posture","floor","-p","x"], { stdio:["ignore","pipe","pipe"], env:{...process.env, PATH:""+process.env.EP+"/bin:"+process.env.PATH, HOME:process.env.EP+"/home"}});
 let e=""; c.stderr.on("data",d=>e+=d);
 if (mode==="now") c.stdout.destroy(); else if (mode==="data") c.stdout.once("data",()=>c.stdout.destroy()); else c.stdout.once("data",()=>{c.stdout.pause(); setTimeout(()=>c.stdout.destroy(),ms)});
 c.on("close",code=>r(code+" "+(code===141?"":e.trim().split("\n").pop())));});
for (const [m,ms,n] of [["now",0,30],["data",0,240],["delay",5,45],["delay",60,30]]) { const t={}; await Promise.all([0,1,2].map(async()=>{for(let i=0;i<Math.ceil(n/3);i++){const k=await run(m,ms); t[k]=(t[k]||0)+1;}})); console.log(m,ms,JSON.stringify(t)); }
