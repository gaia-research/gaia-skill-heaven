// Her pictures, version 6. Written by a script from the originals: sizes and places belong to the files beside it.
import lucy_zero_flow_webp from './lucy-zero-flow.webp'
import lucy_zero_relief_webp from './lucy-zero-relief.webp'
import lucy_zero_webp from './lucy-zero.webp'
import lucy_zero_s_webp from './lucy-zero-s.webp'
import lucy_heaven_flow_webp from './lucy-heaven-flow.webp'
import lucy_heaven_lids_webp from './lucy-heaven-lids.webp'
import lucy_heaven_eyes_webp from './lucy-heaven-eyes.webp'
import lucy_heaven_relief_webp from './lucy-heaven-relief.webp'
import lucy_heaven_webp from './lucy-heaven.webp'
import lucy_heaven_s_webp from './lucy-heaven-s.webp'
import lucy_hell_flow_webp from './lucy-hell-flow.webp'
import lucy_hell_relief_webp from './lucy-hell-relief.webp'
import lucy_hell_webp from './lucy-hell.webp'
import lucy_hell_s_webp from './lucy-hell-s.webp'
import lucy_ultra_flow_webp from './lucy-ultra-flow.webp'
import lucy_ultra_lids_webp from './lucy-ultra-lids.webp'
import lucy_ultra_relief_webp from './lucy-ultra-relief.webp'
import lucy_ultra_webp from './lucy-ultra.webp'
import lucy_ultra_s_webp from './lucy-ultra-s.webp'
import glass_heaven_fpk from './glass-heaven.fpk?url'
import glass_hell_fpk from './glass-hell.fpk?url'
import glass_ultra_fpk from './glass-ultra.fpk?url'
import type { LucyPack } from '../stage/types'

const pack: LucyPack = {
  id: "v6",
  stills: {
    zero: { src: lucy_zero_webp, bytes: 365846, relief: { src: lucy_zero_relief_webp, bytes: 27518 }, rect: {"x": 0.217, "y": 0.2845, "w": 0.61, "h": 0.61}, face: [0.472, 0.425], focus: [0.459, 0.657], ground: 0.86, camera: {"zoom": 1.153, "at": [0.522, 0.615]}, sway: [], flow: { src: lucy_zero_flow_webp, bytes: 13538, amp: 0.0045, waves: 1.38, pace: 0.75 } },
    heaven: { src: lucy_heaven_webp, bytes: 403664, relief: { src: lucy_heaven_relief_webp, bytes: 25248 }, rect: {"x": 0.025, "y": 0.025, "w": 0.95, "h": 0.95}, face: [0.595, 0.249], focus: [0.358, 0.158], camera: {"zoom": 1.0526, "at": [0.5, 0.5]}, sway: [], flow: { src: lucy_heaven_flow_webp, bytes: 21180, amp: 0.0105, waves: 2.645, pace: 2.1 }, lids: { src: lucy_heaven_lids_webp, bytes: 16514, box: [0.55202, 0.21649, 0.11532, 0.0471], frames: 4 }, eyes: { src: lucy_heaven_eyes_webp, bytes: 132930, x: 0.2 } },
    hell: { src: lucy_hell_webp, bytes: 366938, relief: { src: lucy_hell_relief_webp, bytes: 22112 }, rect: {"x": 0.1425, "y": 0.06, "w": 0.715, "h": 0.8044}, face: [0.4525, 0.2705], focus: [0.7255, 0.5025], sway: [], flow: { src: lucy_hell_flow_webp, bytes: 27740, amp: 0.0125, waves: 3.105, pace: 2.35 } },
    ultra: { src: lucy_ultra_webp, bytes: 355128, relief: { src: lucy_ultra_relief_webp, bytes: 20196 }, rect: {"x": 0.0196, "y": 0.0358, "w": 0.96, "h": 1.0145}, face: [0.404, 0.376], focus: [0.519, 0.439], camera: {"zoom": 1.04, "at": [0.399, 0.501]}, sway: [], flow: { src: lucy_ultra_flow_webp, bytes: 22456, amp: 0.0095, waves: 2.415, pace: 2.0 }, lids: { src: lucy_ultra_lids_webp, bytes: 11116, box: [0.34516, 0.31486, 0.05484, 0.03886], frames: 4 } },
  },
  small: {
    zero: { src: lucy_zero_s_webp, bytes: 210434 },
    heaven: { src: lucy_heaven_s_webp, bytes: 225140 },
    hell: { src: lucy_hell_s_webp, bytes: 205344 },
    ultra: { src: lucy_ultra_s_webp, bytes: 199444 },
  },
  // the glass behind her, drawn: lines, not footage
  wings: { heaven: { src: glass_heaven_fpk, bytes: 61363 }, hell: { src: glass_hell_fpk, bytes: 70664 }, ultra: { src: glass_ultra_fpk, bytes: 65287 } },
}
export default pack
