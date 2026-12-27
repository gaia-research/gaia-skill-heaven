// Her pictures: Zero and Ultra version 7, Heaven and Hell version 6. Written by a script from the originals: sizes and places belong to the files beside it.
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
import lucy_zero_webp from './lucy-zero.webp'
import lucy_zero_flow_webp from './lucy-zero-flow.webp'
import lucy_zero_relief_webp from './lucy-zero-relief.webp'
import lucy_zero_s_webp from './lucy-zero-s.webp'
import lucy_ultra_webp from './lucy-ultra.webp'
import lucy_ultra_flow_webp from './lucy-ultra-flow.webp'
import lucy_ultra_lids_webp from './lucy-ultra-lids.webp'
import lucy_ultra_aura_webp from './lucy-ultra-aura.webp'
import lucy_ultra_limbs_webp from './lucy-ultra-limbs.webp'
import lucy_ultra_relief_webp from './lucy-ultra-relief.webp'
import lucy_ultra_s_webp from './lucy-ultra-s.webp'
import glass_heaven_fpk from './glass-heaven.fpk?url'
import glass_hell_fpk from './glass-hell.fpk?url'
import glass_ultra_fpk from './glass-ultra.fpk?url'
import type { LucyPack } from '../stage/types'

const pack: LucyPack = {
  id: "v6",
  stills: {
    zero: { src: lucy_zero_webp, bytes: 362572, flow: { src: lucy_zero_flow_webp, bytes: 16292, amp: 0.0045, waves: 1.38, pace: 0.75 }, relief: { src: lucy_zero_relief_webp, bytes: 32346 }, rect: {"x": 0.217, "y": 0.2845, "w": 0.61, "h": 0.61}, face: [0.472, 0.425], focus: [0.459, 0.657], ground: 0.86, camera: {"zoom": 1.153, "at": [0.522, 0.615]}, sway: [] },
    heaven: { src: lucy_heaven_webp, bytes: 403664, relief: { src: lucy_heaven_relief_webp, bytes: 25248 }, rect: {"x": 0.025, "y": 0.025, "w": 0.95, "h": 0.95}, face: [0.595, 0.249], focus: [0.358, 0.158], camera: {"zoom": 1.0526, "at": [0.5, 0.5]}, sway: [], flow: { src: lucy_heaven_flow_webp, bytes: 21180, amp: 0.0105, waves: 2.645, pace: 2.1 }, lids: { src: lucy_heaven_lids_webp, bytes: 16514, box: [0.55202, 0.21649, 0.11532, 0.0471], frames: 4 }, eyes: { src: lucy_heaven_eyes_webp, bytes: 132930, x: 0.2 } },
    hell: { src: lucy_hell_webp, bytes: 366938, relief: { src: lucy_hell_relief_webp, bytes: 22112 }, rect: {"x": 0.1425, "y": 0.06, "w": 0.715, "h": 0.8044}, face: [0.4525, 0.2705], focus: [0.7255, 0.5025], sway: [], flow: { src: lucy_hell_flow_webp, bytes: 27740, amp: 0.0125, waves: 3.105, pace: 2.35 } },
    ultra: { src: lucy_ultra_webp, bytes: 423808, flow: { src: lucy_ultra_flow_webp, bytes: 23606, amp: 0.0088, waves: 2.185, pace: 1.9 }, lids: { src: lucy_ultra_lids_webp, bytes: 6264, box: [0.43655, 0.19431, 0.05871, 0.03627], frames: 4 }, aura: { src: lucy_ultra_aura_webp, bytes: 79758, top: 0.34923 }, limbs: { src: lucy_ultra_limbs_webp, bytes: 3872, right: {"shoulder": [0.4081, 0.2935], "elbow": [0.3248, 0.3734], "wrist": [0.2301, 0.4607], "guard": [0.1998, 0.5259], "point": [0.0663, 0.8489]}, left: {"shoulder": [0.589, 0.2935], "elbow": [0.6752, 0.3815], "wrist": [0.7528, 0.4627], "guard": [0.7831, 0.5292], "point": [0.9148, 0.8502]} }, relief: { src: lucy_ultra_relief_webp, bytes: 22766 }, rect: {"x": 0.06, "y": 0.035, "w": 0.88, "h": 0.9312}, face: [0.5, 0.2351], focus: [0.5, 0.4353], camera: {"zoom": 0.87, "at": [0.5, 0.49]}, star: [0.4683, 0.2127, 0.0052], sway: [] },
  },
  small: {
    zero: { src: lucy_zero_s_webp, bytes: 211222 },
    heaven: { src: lucy_heaven_s_webp, bytes: 225140 },
    hell: { src: lucy_hell_s_webp, bytes: 205344 },
    ultra: { src: lucy_ultra_s_webp, bytes: 241078 },
  },
  // the glass behind her, drawn: lines, not footage
  wings: { heaven: { src: glass_heaven_fpk, bytes: 61363 }, hell: { src: glass_hell_fpk, bytes: 70664 }, ultra: { src: glass_ultra_fpk, bytes: 64800 } },
}
export default pack
