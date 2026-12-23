// Loads the launchers' own TypeScript, for `node --import` or a plain import.
//
// By default tsx reads tsconfig.json from the folder the command was started in, and that file can
// point our imports at other code. People start launchers inside projects they have just cloned, so
// only our own files may decide what is loaded.
import { register } from "tsx/esm/api";

register({ tsconfig: false });
