import { tsImport } from "tsx/esm/api";
const { harnessInvocation } = await tsImport("../../packages/core/src/spawn.ts", import.meta.url);
process.stdout.write(JSON.stringify(harnessInvocation(process.argv[2], [])));
