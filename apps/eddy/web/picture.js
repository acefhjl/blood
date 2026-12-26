// Draws the world. The simulation hands over plain numbers; every look knob is a uniform here.
//
// Order: ink and drawn walls, then sparks, then liquid (which bends what is behind it), then glow
// and the lens effects. Everything up to the lens is linear light in half floats.

const FULL = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = p;
  gl_Position = vec4(p * 2. - 1., 0., 1.);
}`

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
`

// A cubic read in four taps, so coarse grids look smooth instead of faceted.
const SOFT = `
vec4 soft(sampler2D t, vec2 at, vec2 size) {
  vec2 p = at - .5, i = floor(p), f = p - i, g = 1. - f;
  vec2 w0 = g * g * g / 6., w3 = f * f * f / 6.;
  vec2 w1 = (4. - 6. * f * f + 3. * f * f * f) / 6., w2 = 1. - w0 - w1 - w3;
  vec2 a = w0 + w1, b = w2 + w3;
  vec2 lo = (i - .5 + w1 / a) / size, hi = (i + 1.5 + w3 / b) / size;
  return (texture(t, lo) * a.x + texture(t, vec2(hi.x, lo.y)) * b.x) * a.y
       + (texture(t, vec2(lo.x, hi.y)) * a.x + texture(t, hi) * b.x) * b.y;
}`

const INK = HEAD + SOFT + `
uniform sampler2D dye, flow, wall, ramp;
uniform vec2 dyeSize, flowSize, box, light;
uniform vec3 back, wallTint;
uniform int mode;
uniform float inkOn, walled, range, strength, relief, shine, contours, bands;

float peak(vec3 c) { return max(c.r, max(c.g, c.b)); }
float tone(vec4 d, vec4 f) {
  if (mode == 0) return peak(d.rgb);
  if (mode == 1) return peak(d.rgb) * range;
  if (mode == 2) return length(f.xy) * .7 * range;
  if (mode == 3) return d.a * .5 * range;
  if (mode == 4) return f.z * .025 * range;
  return f.w * 22. * range;
}
float toneAt(vec2 s) {
  return tone(texture(dye, (s * (dyeSize - 2.) + 1.) / dyeSize), texture(flow, (s * (flowSize - 2.) + 1.) / flowSize));
}
void main() {
  vec2 s = vec2(uv.x, 1. - uv.y);
  vec3 c = back;
  if (inkOn > .5) {
    vec4 d = max(soft(dye, s * (dyeSize - 2.) + 1., dyeSize), 0.);
    vec4 f = soft(flow, s * (flowSize - 2.) + 1., flowSize);
    float t = tone(d, f), plain = t;
    if (bands > 0.) {
      float x = t * bands, w = fwidth(x) + .001;
      t = (floor(x) + smoothstep(.5 - w, .5 + w, fract(x))) / bands;
    }
    vec3 ink;
    float cover;
    if (mode == 0) {
      ink = d.rgb * strength * (plain > .0001 ? t / plain : 1.);
      cover = 1. - exp(-3.2 * t * strength);
    } else if (mode < 4) {
      ink = texture(ramp, vec2(clamp(t, 0., 1.), .5)).rgb * strength * (1. + max(t - 1., 0.) * .6);
      cover = smoothstep(0., .22, t);
      ink *= cover;
    } else {
      ink = texture(ramp, vec2(clamp(.5 + t * .5, 0., 1.), .5)).rgb * strength;
      cover = smoothstep(.01, .3, abs(t));
      ink *= cover;
    }
    if (relief > 0. || shine > 0.) {
      vec2 e = 1.4 / (mode == 0 || mode == 1 || mode == 3 ? dyeSize : flowSize);
      vec2 g = vec2(toneAt(s + vec2(e.x, 0.)) - toneAt(s - vec2(e.x, 0.)), toneAt(s + vec2(0., e.y)) - toneAt(s - vec2(0., e.y))) / (2. * e * box);
      vec3 l = normalize(vec3(light, .75));
      vec3 n = normalize(vec3(-g * .05 * relief, 1.));
      ink *= max(1. + (dot(n, l) / l.z - 1.) * .8, .08);
      vec3 m = normalize(vec3(-g * .045 * (.7 + relief), 1.));
      ink += pow(max(dot(m, normalize(l + vec3(0., 0., 1.))), 0.), 70.) * shine * cover * (.25 + ink);
    }
    if (contours > 0.) {
      float x = plain * (bands > 0. ? bands : 9.);
      float line = 1. - smoothstep(.4, 1.5, abs(fract(x) - .5) / (fwidth(x) + .0001));
      ink = mix(ink, ink * .12, line * contours * smoothstep(.0, .06, abs(plain)));
    }
    c = back * (1. - clamp(cover, 0., 1.)) + ink;
  }
  if (walled > .5) {
    vec2 at = s * (flowSize - 2.) + 1., e = vec2(1., 0.);
    float w = soft(wall, at, flowSize).r;
    float slope = dot(vec2(soft(wall, at + e.xy, flowSize).r - soft(wall, at - e.xy, flowSize).r, soft(wall, at + e.yx, flowSize).r - soft(wall, at - e.yx, flowSize).r), light);
    float edge = fwidth(w) + .02;
    c = mix(c, wallTint * clamp(1. - slope * .9, .35, 1.7), smoothstep(.5 - edge, .5 + edge, w));
  }
  color = vec4(c, 1.);
}`

const SPARK_V = `#version 300 es
layout(location = 0) in vec4 body;
layout(location = 1) in vec2 look;
uniform sampler2D ramp;
uniform vec2 box, res;
uniform float size, stretch, opacity, paint, unit;
uniform int shape;
out vec2 at;
flat out vec4 tint;
flat out float len, edge;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  float r = max(size * abs(look.y) * unit * .5, .01);
  // Below a pixel a spark gets fainter instead of smaller, so it never flickers.
  float r1 = max(r, .75);
  float faint = r * r / (r1 * r1);
  float speed = length(body.zw);
  vec2 way = speed > .0001 ? body.zw / speed : vec2(1., 0.);
  len = min(speed * stretch * 26. * unit / r1, 60.);
  edge = 1.3 / r1;
  at = corner * vec2(1. + len + edge, 1. + edge);
  vec2 p = at * r1;
  p = vec2(p.x * way.x - p.y * way.y, p.x * way.y + p.y * way.x);
  vec2 s = body.xy / box + p / res;
  gl_Position = vec4(s.x * 2. - 1., 1. - s.y * 2., 0., 1.);
  float a = opacity * faint * clamp(abs(look.y) * 3., 0., 1.) / (1. + len * .25);
  tint = vec4(texture(ramp, vec2(clamp(look.x, 0., 1.) * .82 + .18, .5)).rgb * a, a * paint);
}`

const SPARK_F = `#version 300 es
precision highp float;
in vec2 at;
flat in vec4 tint;
flat in float len, edge;
uniform int shape;
out vec4 color;
void main() {
  vec2 q = vec2(max(abs(at.x) - len, 0.), at.y);
  float d = length(q), k;
  if (shape == 1) { k = max(1. - d, 0.); k = k * k * (1. + k) * 1.1; }
  else if (shape == 2) k = 1. - smoothstep(.16, .16 + edge, abs(d - .8));
  else if (shape == 3) { d = max(q.x, abs(q.y)); k = 1. - smoothstep(.82 - edge * .5, .82 + edge * .5, d); }
  else if (shape == 4) { vec2 a = abs(q); k = max(1. - (sqrt(a.x) + sqrt(a.y)), 0.); k = smoothstep(0., .22, k) + max(1. - d * 3., 0.); }
  else k = 1. - smoothstep(1. - edge * .5, 1. + edge * .5, d);
  if (k <= .002) discard;
  color = tint * k;
}`

const DROP_V = `#version 300 es
layout(location = 0) in vec3 body;
layout(location = 1) in vec2 speed;
uniform vec2 box;
uniform float reach;
out vec2 at;
flat out vec3 info;
void main() {
  at = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec2 s = (body.xy + at * reach) / box;
  info = vec3(body.z, speed);
  gl_Position = vec4(s.x * 2. - 1., 1. - s.y * 2., 0., 1.);
}`

const FIELD_F = `#version 300 es
precision highp float;
in vec2 at;
flat in vec3 info;
uniform float weight;
out vec4 color;
void main() {
  float d = max(1. - dot(at, at), 0.);
  float w = d * d * weight;
  color = vec4(clamp(info.x, 0., 1.) * w, w, 0., 0.);
}`

// Drops drawn one by one as small glass beads.
const BEAD_F = `#version 300 es
precision highp float;
in vec2 at;
flat in vec3 info;
uniform sampler2D ramp;
uniform float opacity, gloss, rim;
uniform vec2 light;
out vec4 color;
void main() {
  float d = length(at), w = fwidth(d);
  float a = 1. - smoothstep(1. - w * 1.5, 1., d);
  if (a <= 0.) discard;
  vec3 n = vec3(at, sqrt(max(1. - d * d, 0.)));
  vec3 l = normalize(vec3(light, .8));
  vec3 c = texture(ramp, vec2(clamp(info.x, 0., 1.), .5)).rgb;
  vec3 o = c * (.35 + .75 * max(dot(n, l), 0.)) + c * pow(d, 4.) * rim * .5;
  o += pow(max(dot(n, normalize(l + vec3(0., 0., 1.))), 0.), 60.) * gloss * .8;
  a *= opacity;
  color = vec4(o * a, a);
}`

const LIQUID = HEAD + SOFT + `
uniform sampler2D scene, field, ramp;
uniform vec2 fieldSize, box, light;
uniform int look;
uniform float edge, opacity, gloss, rim, bend, unitField;
vec3 sky(vec3 r, vec3 c) {
  float y = -r.y * .5 + .5, x = r.x;
  float band = smoothstep(.42, .5, y) * (1. - smoothstep(.5, .95, y) * .55);
  float strip = smoothstep(.03, .0, abs(y - .72 - x * .08) - .035);
  return c * (.06 + .95 * band) + (c * .5 + .5) * strip * .9 + c * smoothstep(.45, .1, y) * .22;
}
void main() {
  vec3 base = texture(scene, uv).rgb;
  vec2 at = uv * fieldSize;
  vec4 f = soft(field, at, fieldSize);
  float w = fwidth(f.g) + .0001;
  float a = smoothstep(edge - w, edge + w, f.g);
  if (a <= 0.) { color = vec4(base, 1.); return; }
  float e = 1.5;
  vec2 g = vec2(soft(field, at + vec2(e, 0.), fieldSize).g - soft(field, at - vec2(e, 0.), fieldSize).g,
                soft(field, at - vec2(0., e), fieldSize).g - soft(field, at + vec2(0., e), fieldSize).g) / (2. * e) * unitField;
  float body = clamp((f.g - edge) / (1. - edge), 0., 1.);
  // Steep at the skin and flat inside, like a bead of water.
  float dome = 1. - body;
  vec3 n = normalize(vec3(-g / (f.g + .1) * (.05 + .95 * dome * dome), .6));
  vec3 l = normalize(vec3(light, .8));
  vec3 h = normalize(l + vec3(0., 0., 1.));
  vec3 c = texture(ramp, vec2(clamp(f.r / max(f.g, .0001), 0., 1.), .5)).rgb;
  float lit = max(dot(n, l), 0.), facing = 1. - n.z;
  vec3 o;
  if (look == 0) {
    vec2 off = n.xy * vec2(1., -1.) * bend * .055 / box;
    vec3 behind = texture(scene, clamp(uv - off, .001, .999)).rgb;
    vec3 inner = c * (.42 + .5 * lit + .25 * body);
    o = mix(behind * mix(vec3(1.), c * 1.3 + .12, .75), inner, opacity * (.45 + .55 * body));
    o += (c * .6 + .4) * pow(facing, 1.6) * rim * .9;
    o += pow(max(dot(n, h), 0.), 90.) * gloss * 1.5;
  } else if (look == 1) {
    o = mix(base, c * (.62 + .42 * lit), opacity);
    o += c * pow(facing, 2.) * rim * .35;
    o += smoothstep(.93, .96, dot(n, h)) * dome * gloss * .28;
  } else {
    vec3 r = reflect(vec3(0., 0., -1.), n);
    o = mix(base, sky(r, c), opacity);
    o += pow(max(dot(n, h), 0.), 50.) * gloss * 1.2 + c * pow(facing, 2.2) * rim * .6;
  }
  color = vec4(mix(base, o, a), 1.);
}`

const COPY = HEAD + `
uniform sampler2D from;
uniform float gain;
void main() { color = texture(from, uv) * gain; }`

const DOWN = HEAD + `
uniform sampler2D from;
uniform vec2 px;
uniform float floorAt;
vec3 tap(vec2 o) {
  vec3 c = min(texture(from, uv + o * px).rgb, vec3(24.));
  if (floorAt < 0.) return c;
  float m = max(c.r, max(c.g, c.b));
  return c * smoothstep(floorAt * .6, floorAt * 1.4 + .02, m);
}
void main() {
  color = vec4((tap(vec2(0.)) * 4. + tap(vec2(1., 1.)) + tap(vec2(-1., 1.)) + tap(vec2(1., -1.)) + tap(vec2(-1., -1.))) / 8., 1.);
}`

const UP = HEAD + `
uniform sampler2D from;
uniform vec2 px;
uniform float gain;
void main() {
  vec3 c = texture(from, uv + vec2(-2., 0.) * px).rgb + texture(from, uv + vec2(2., 0.) * px).rgb
    + texture(from, uv + vec2(0., 2.) * px).rgb + texture(from, uv + vec2(0., -2.) * px).rgb
    + 2. * (texture(from, uv + px).rgb + texture(from, uv - px).rgb + texture(from, uv + vec2(px.x, -px.y)).rgb + texture(from, uv + vec2(-px.x, px.y)).rgb);
  color = vec4(c / 12. * gain, 1.);
}`

const LENS = HEAD + `
uniform sampler2D scene, bloom;
uniform vec2 res;
uniform float glow, exposure, contrast, saturation, hue, vignette, split, grain, pixels, facets, turn, time;
vec3 spin(vec3 c, float a) {
  const vec3 k = vec3(.57735);
  return c * cos(a) + cross(k, c) * sin(a) + k * dot(k, c) * (1. - cos(a));
}
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
void main() {
  vec2 p = uv;
  if (pixels > 0.) p = (floor(p * res / pixels) + .5) * pixels / res;
  if (facets > 0.) {
    float narrow = min(res.x, res.y), seg = 6.2831853 / facets;
    vec2 q = (p - .5) * res / narrow;
    float a = abs(mod(atan(q.x, q.y) + turn, seg) - seg * .5), r = length(q);
    q = r * (res.y > res.x ? vec2(sin(a), cos(a)) : vec2(cos(a), sin(a)));
    p = q * narrow / res + .5;
    p = 1. - abs(1. - mod(p, 2.));
  }
  vec2 off = (p - .5) * split * .012;
  vec3 c = split > 0. ? vec3(texture(scene, p + off).r, texture(scene, p).g, texture(scene, p - off).b) : texture(scene, p).rgb;
  if (glow > 0.) c += texture(bloom, p).rgb * glow;
  c = max(c * exposure, 0.);
  if (hue != 0.) c = max(spin(c, hue * 6.2831853), 0.);
  c = max(mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, saturation), 0.);
  c = .2 * pow(c / .2, vec3(contrast));
  vec2 v = (uv - .5) * 1.25;
  c *= mix(1., smoothstep(1.05, .1, length(v)), min(vignette, 1.)) * (vignette > 1. ? mix(1., smoothstep(.75, .1, length(v)), vignette - 1.) : 1.);
  // Colours stay exact until they near white, then roll off instead of clipping.
  c = mix(c, .7 + .3 * (1. - exp(-(c - .7) / .3)), step(.7, c));
  c = mix(c * 12.92, 1.055 * pow(max(c, .0031), vec3(1. / 2.4)) - .055, step(.0031, c));
  c += (hash(gl_FragCoord.xy + fract(time) * 531.) - .5) * (grain * .28 + 1. / 255.);
  color = vec4(c, 1.);
}`

const linear = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }
const unpack = rgb => [linear(rgb >> 16 & 255), linear(rgb >> 8 & 255), linear(rgb & 255)]

class Picture {
  constructor(canvas) {
    this.canvas = canvas
    this.open()
  }

  // Everything the graphics chip holds. Called again when the browser takes the context away.
  open() {
    const gl = this.gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false })
    if (!gl) throw Error('This browser can\u2019t draw with WebGL 2.')
    this.deep = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))
    this.programs = {
      ink: this.link(FULL, INK), spark: this.link(SPARK_V, SPARK_F), field: this.link(DROP_V, FIELD_F), bead: this.link(DROP_V, BEAD_F),
      liquid: this.link(FULL, LIQUID), copy: this.link(FULL, COPY), down: this.link(FULL, DOWN), up: this.link(FULL, UP), lens: this.link(FULL, LENS),
    }
    this.sheets = {}
    this.targets = {}
    if (this.deep) {
      // Some phones offer half floats and then can't draw into them.
      this.target('trial', 4, 4)
      this.deep = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
      this.drop('trial')
    }
    this.rampSeen = -1
    this.empty = gl.createVertexArray()
    this.sparks = this.mesh(6, [4, 2])
    this.drops = this.mesh(5, [3, 2])
    gl.disable(gl.DEPTH_TEST)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
  }

  link(vert, frag) {
    const gl = this.gl, program = gl.createProgram()
    for (const [kind, text] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
      const shader = gl.createShader(kind)
      gl.shaderSource(shader, text)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw Error(gl.getShaderInfoLog(shader))
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw Error(gl.getProgramInfoLog(program))
    const at = {}, count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) || 0
    for (let i = 0; i < count; i++) {
      const u = gl.getActiveUniform(program, i)
      at[u.name] = { where: gl.getUniformLocation(program, u.name), type: u.type }
    }
    return { program, at }
  }

  mesh(stride, parts) {
    const gl = this.gl, array = gl.createVertexArray(), buffer = gl.createBuffer()
    gl.bindVertexArray(array)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    let offset = 0
    parts.forEach((size, i) => {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride * 4, offset * 4)
      gl.vertexAttribDivisor(i, 1)
      offset += size
    })
    gl.bindVertexArray(null)
    return { array, buffer, room: 0, stride }
  }

  fill(mesh, floats, count) {
    const gl = this.gl, need = count * mesh.stride
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer)
    if (need > mesh.room) {
      mesh.room = Math.ceil(need * 1.25)
      gl.bufferData(gl.ARRAY_BUFFER, mesh.room * 4, gl.DYNAMIC_DRAW)
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, floats, 0, need)
  }

  // Copies a grid of floats into a texture, making it anew only when the grid changes size.
  sheet(name, w, h, floats, lanes = 4) {
    const gl = this.gl
    let s = this.sheets[name]
    gl.activeTexture(gl.TEXTURE0)
    if (!s || s.w !== w || s.h !== h) {
      if (s) gl.deleteTexture(s.texture)
      s = this.sheets[name] = { texture: gl.createTexture(), w, h }
      gl.bindTexture(gl.TEXTURE_2D, s.texture)
      gl.texStorage2D(gl.TEXTURE_2D, 1, lanes === 4 ? gl.RGBA16F : gl.R16F, w, h)
      this.smooth()
    } else gl.bindTexture(gl.TEXTURE_2D, s.texture)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, lanes === 4 ? gl.RGBA : gl.RED, gl.FLOAT, floats, 0)
    return s
  }

  smooth() {
    const gl = this.gl
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  target(name, w, h) {
    const gl = this.gl
    let t = this.targets[name]
    if (t && t.w === w && t.h === h) return t
    if (t) { gl.deleteTexture(t.texture); gl.deleteFramebuffer(t.frame) }
    t = this.targets[name] = { texture: gl.createTexture(), frame: gl.createFramebuffer(), w, h, fresh: true }
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, t.texture)
    gl.texStorage2D(gl.TEXTURE_2D, 1, this.deep ? gl.RGBA16F : gl.RGBA8, w, h)
    this.smooth()
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.texture, 0)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    return t
  }

  drop(name) {
    const t = this.targets[name]
    if (!t) return
    this.gl.deleteTexture(t.texture)
    this.gl.deleteFramebuffer(t.frame)
    delete this.targets[name]
  }

  aim(target) {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.frame : null)
    gl.viewport(0, 0, target ? target.w : this.canvas.width, target ? target.h : this.canvas.height)
  }

  use(name, values) {
    const gl = this.gl, { program, at } = this.programs[name]
    gl.useProgram(program)
    let unit = 0
    for (const key in values) {
      const u = at[key], v = values[key]
      if (!u) continue
      if (u.type === gl.SAMPLER_2D) {
        gl.activeTexture(gl.TEXTURE0 + unit)
        gl.bindTexture(gl.TEXTURE_2D, v.texture)
        gl.uniform1i(u.where, unit++)
      } else if (u.type === gl.INT) gl.uniform1i(u.where, v)
      else if (u.type === gl.FLOAT) gl.uniform1f(u.where, v)
      else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.where, v)
      else gl.uniform3fv(u.where, v)
    }
  }

  cover() {
    const gl = this.gl
    gl.bindVertexArray(this.empty)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  // `d` maps a knob's key to its live value; `world` reads the simulation; `ease` lightens the load.
  draw(world, d, info, ease, seconds) {
    const gl = this.gl, canvas = this.canvas
    if (gl.isContextLost()) return
    const box = [info.width, info.height]
    const dpr = Math.min(devicePixelRatio || 1, 3) * d.render_scale * (1 - .35 * ease)
    const w = Math.max(16, Math.round(canvas.clientWidth * dpr)), h = Math.max(16, Math.round(canvas.clientHeight * dpr))
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
    const unit = Math.min(w, h) / 390
    const light = (a => [-Math.sin(a), Math.cos(a)])(d.ink_light_angle * Math.PI / 180)
    const over = [light[0], light[1]]

    if (this.rampSeen !== info.ramp) {
      this.sheet('ramp', 256, 1, world.floats('ramp', 1024))
      this.rampSeen = info.ramp
    }
    const ramp = this.sheets.ramp
    if (d.ink_on || !this.sheets.dye) {
      this.sheet('dye', info.dyeX + 2, info.dyeY + 2, world.floats('dye', (info.dyeX + 2) * (info.dyeY + 2) * 4))
      this.sheet('flow', info.flowX + 2, info.flowY + 2, world.floats('flow', (info.flowX + 2) * (info.flowY + 2) * 4))
    }
    if (info.walled || !this.sheets.wall) this.sheet('wall', info.flowX + 2, info.flowY + 2, world.floats('wall', (info.flowX + 2) * (info.flowY + 2)), 1)

    // Ink, or just the background.
    gl.disable(gl.BLEND)
    let scene = this.target('scene', w, h)
    this.aim(scene)
    this.use('ink', {
      dye: this.sheets.dye, flow: this.sheets.flow, wall: this.sheets.wall, ramp,
      dyeSize: [this.sheets.dye.w, this.sheets.dye.h], flowSize: [this.sheets.wall.w, this.sheets.wall.h], box, light: over,
      back: unpack(d.backdrop), wallTint: unpack(d.wall_colour), mode: d.ink_colour, inkOn: d.ink_on, walled: +info.walled,
      range: d.ink_range, strength: d.ink_strength, relief: d.ink_relief, shine: d.ink_shine, contours: d.ink_contours, bands: d.ink_bands,
    })
    this.cover()

    // Sparks, straight in or through a slowly fading layer.
    this.shown = { sparks: 0, drops: 0 }
    if (d.sparks_on) {
      const count = this.shown.sparks = world.count('sparks', Math.max(info.sparks, 1) * 6)
      const trail = d.spark_trails > 0
      const keep = trail ? Math.pow(.5 + .497 * Math.pow(d.spark_trails, .35), Math.min(seconds * 60, 3)) : 0
      if (count) this.fill(this.sparks, world.seen, count)
      if (trail) {
        const layer = this.target('trails', w, h)
        this.aim(layer)
        gl.enable(gl.BLEND)
        gl.blendColor(keep, keep, keep, keep)
        gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR)
        this.use('copy', { from: ramp, gain: 0 })
        this.cover()
      } else {
        this.drop('trails')
        gl.enable(gl.BLEND)
      }
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      if (count) {
        this.use('spark', {
          ramp, box, res: [w, h], size: d.spark_size, stretch: d.spark_stretch, unit, shape: d.spark_shape, paint: d.spark_blend,
          opacity: d.spark_opacity * (trail && !d.spark_blend ? Math.sqrt(1 - keep) * 1.1 : 1),
        })
        gl.bindVertexArray(this.sparks.array)
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count)
      }
      if (trail) {
        this.aim(scene)
        this.use('copy', { from: this.targets.trails, gain: 1 })
        this.cover()
      }
      gl.disable(gl.BLEND)
    } else this.drop('trails')

    // Liquid: beads one by one, or a merged skin over a summed field.
    if (d.liquid_on && info.drops) {
      const count = this.shown.drops = world.count('drops', info.drops * 5)
      if (count) this.fill(this.drops, world.seen, count)
      const gap = d.liquid_size * Math.sqrt(Math.PI / (d.liquid_packing * 6))
      gl.enable(gl.BLEND)
      if (d.liquid_style === 3) {
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
        this.use('bead', { ramp, box, light: over, reach: gap * .62 * d.liquid_blob, opacity: d.liquid_opacity, gloss: d.liquid_gloss, rim: d.liquid_rim })
        gl.bindVertexArray(this.drops.array)
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count)
        gl.disable(gl.BLEND)
      } else {
        const reach = gap * 1.9 * d.liquid_blob
        // One drop's peak, set so that a settled pool sums to 1 whatever the drop size.
        const weight = Math.min(gap * gap * 3 / (Math.PI * reach * reach), 1)
        // The skin sits where a lone drop would show about its real size, so spray stays spray.
        const edge = weight * (1 - Math.min(.85 * gap / reach, .7) ** 2) ** 2
        const field = this.target('field', Math.ceil(w / 2.5), Math.ceil(h / 2.5))
        this.aim(field)
        gl.clearColor(0, 0, 0, 0)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.blendFunc(gl.ONE, gl.ONE)
        this.use('field', { box, reach, weight })
        gl.bindVertexArray(this.drops.array)
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count)
        gl.disable(gl.BLEND)
        const wet = this.target('wet', w, h)
        this.aim(wet)
        this.use('liquid', {
          scene, field, ramp, fieldSize: [field.w, field.h], box, light: over, look: d.liquid_style, edge,
          opacity: d.liquid_opacity, gloss: d.liquid_gloss, rim: d.liquid_rim, bend: d.liquid_bend, unitField: Math.min(field.w, field.h) * reach,
        })
        this.cover()
        scene = wet
      }
    } else { this.drop('wet'); this.drop('field') }

    const glow = d.glow > 0 ? this.bloom(scene, d.glow_floor, d.glow_reach) : ramp
    this.aim(null)
    this.use('lens', {
      scene, bloom: glow, res: [w, h], glow: d.glow, exposure: d.exposure, contrast: d.contrast, saturation: d.saturation,
      hue: d.hue_shift + (d.hue_cycle ? info.time * d.hue_cycle * .2 % 1 : 0), vignette: d.vignette, split: d.split, grain: d.grain,
      pixels: d.pixels > 1 ? d.pixels * unit : 0, facets: d.kaleidoscope > 1 ? d.kaleidoscope : 0, turn: info.time * d.kaleidoscope_turn, time: info.time,
    })
    this.cover()
  }

  bloom(scene, floorAt, reach) {
    const gl = this.gl, levels = []
    let from = scene, w = scene.w, h = scene.h
    for (let i = 0; i < 6; i++) {
      w = Math.max(w >> 1, 4)
      h = Math.max(h >> 1, 4)
      const to = this.target('glow' + i, w, h)
      this.aim(to)
      this.use('down', { from, px: [1 / from.w, 1 / from.h], floorAt: i ? -1 : floorAt })
      this.cover()
      levels.push(to)
      from = to
      if (Math.min(w, h) < 14) break
    }
    // Each wider blur is folded into the next finer one; `reach` says how much of it survives.
    const carry = .35 + reach * .75
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    let sum = 1, term = 1
    for (let i = levels.length - 1; i > 0; i--) {
      const small = levels[i], big = levels[i - 1]
      this.aim(big)
      this.use('up', { from: small, px: [.5 / small.w, .5 / small.h], gain: carry })
      this.cover()
      term *= carry
      sum += term
    }
    gl.disable(gl.BLEND)
    this.aim(levels[0])
    gl.enable(gl.BLEND)
    const level = 1.6 / sum
    gl.blendColor(level, level, level, level)
    gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR)
    this.use('copy', { from: scene, gain: 0 })
    this.cover()
    gl.disable(gl.BLEND)
    return levels[0]
  }
}
