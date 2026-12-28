// Logs which stdout error a writer sees when its reader leaves, and when.
import { spawn } from "node:child_process";
const w = `let e;const s=process.stdout;s.on("error",x=>e??=x);(async()=>{await null;s.write("a".repeat(3e6))})().then(()=>{const a={destroyed:s.destroyed,ended:s.writableEnded,errored:s.errored?.code??null,ev:e?.code??null};s.write("",c=>{console.error(JSON.stringify({...a,cb:c?.code??null,evAtCb:e?.code??null,erroredAtCb:s.errored?.code??null}));process.exit(0)})})`;
const t = {};
for (let i = 0; i < 150; i++) { const k = await new Promise(r => { const c = spawn(process.execPath, ["-e", w], { stdio: ["ignore","pipe","pipe"] }); let e=""; c.stderr.on("data",d=>e+=d); c.stdout.once("data",()=>c.stdout.destroy()); c.on("close",x=>r(x+" "+e.trim())); }); t[k]=(t[k]||0)+1; }
for (const [k,n] of Object.entries(t)) console.log(n, k);
