/** The few WebGL2 calls the stage needs, with names. No scene library. */

export type GL = WebGL2RenderingContext

export interface Program {
  use(): void
  f(name: string, ...v: number[]): void
  fv(name: string, size: 1 | 2 | 3 | 4, v: Float32Array | readonly number[]): void
  i(name: string, v: number): void
  tex(name: string, unit: number, t: WebGLTexture | null): void
  dispose(): void
}

export function program(gl: GL, vs: string, fs: string): Program {
  const make = (type: number, src: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    return s
  }
  const v = make(gl.VERTEX_SHADER, vs)
  const f = make(gl.FRAGMENT_SHADER, fs)
  const p = gl.createProgram()!
  gl.attachShader(p, v)
  gl.attachShader(p, f)
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`stage shader: ${gl.getShaderInfoLog(v) || gl.getShaderInfoLog(f) || gl.getProgramInfoLog(p)}`)
  }
  gl.deleteShader(v)
  gl.deleteShader(f)
  const at = new Map<string, WebGLUniformLocation | null>()
  const loc = (n: string) => {
    if (!at.has(n)) at.set(n, gl.getUniformLocation(p, n))
    return at.get(n)!
  }
  return {
    use: () => gl.useProgram(p),
    f: (n, ...x) => {
      const l = loc(n)
      if (x.length === 1) gl.uniform1f(l, x[0]!)
      else if (x.length === 2) gl.uniform2f(l, x[0]!, x[1]!)
      else if (x.length === 3) gl.uniform3f(l, x[0]!, x[1]!, x[2]!)
      else gl.uniform4f(l, x[0]!, x[1]!, x[2]!, x[3]!)
    },
    fv: (n, size, x) => {
      const l = loc(n)
      const d = x instanceof Float32Array ? x : new Float32Array(x)
      if (size === 1) gl.uniform1fv(l, d)
      else if (size === 2) gl.uniform2fv(l, d)
      else if (size === 3) gl.uniform3fv(l, d)
      else gl.uniform4fv(l, d)
    },
    i: (n, x) => gl.uniform1i(loc(n), x),
    tex: (n, unit, t) => {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.uniform1i(loc(n), unit)
    },
    dispose: () => gl.deleteProgram(p),
  }
}

export function texture(gl: GL, mip = false): WebGLTexture {
  const t = gl.createTexture()!
  gl.bindTexture(gl.TEXTURE_2D, t)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
  return t
}

/** Uploads a picture with premultiplied alpha, so edges blend cleanly in every browser. */
export function upload(gl: GL, t: WebGLTexture, src: TexImageSource, mip = false, single = false): void {
  gl.bindTexture(gl.TEXTURE_2D, t)
  // for one channel this turns coverage into brightness, which keeps the letters' soft edges
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  if (single) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, src)
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  if (mip) gl.generateMipmap(gl.TEXTURE_2D)
}

export interface Target {
  tex: WebGLTexture
  fbo: WebGLFramebuffer
  w: number
  h: number
}

export function target(gl: GL, w: number, h: number): Target {
  const tex = texture(gl)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
  const fbo = gl.createFramebuffer()!
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
  return { tex, fbo, w, h }
}

export function drop(gl: GL, t: Target | null | undefined): void {
  if (!t) return
  gl.deleteTexture(t.tex)
  gl.deleteFramebuffer(t.fbo)
}

export function copy(gl: GL, from: Target, to: Target): void {
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.fbo)
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.fbo)
  gl.blitFramebuffer(0, 0, from.w, from.h, 0, 0, to.w, to.h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
}
