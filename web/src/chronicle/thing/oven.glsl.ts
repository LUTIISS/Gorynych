/*
 * How a flat drawing becomes a gingerbread, step by step. A height of 1 is a quarter of a centimetre. "deep" is how far inside of a shape a point lies: it is
 * read from how much a blur has left there, which is smoother than counting, and quick.
 */

const DEEP = /* glsl */ `
float deep(float left, float blur) {
  left = clamp(left, .0015, .9985);
  return blur * 4.91 * (pow(left, .14) - pow(1. - left, .14));
}`;

/** The dough is one for all, and lies turned by another sixteenth under each of them. */
const TURNED = /* glsl */ `
uniform vec2 turn; // its cosine and sine
vec2 below(vec2 at) { at -= .5; return vec2(turn.x * at.x - turn.y * at.y, turn.y * at.x + turn.x * at.y) + .5; }
vec2 back(vec2 way) { return vec2(turn.x * way.x + turn.y * way.y, turn.x * way.y - turn.y * way.x); }
vec2 slopeOf(vec4 relief) { vec2 lean = relief.xy * 2. - 1.; return back(lean / sqrt(max(.03, 1. - dot(lean, lean)))); }`;

const HERE = /* glsl */ `
uniform float size;
vec2 here() { return gl_FragCoord.xy / size; }`;

/** Along one direction. No hand is exact, so in the first round the picture is pushed about a little. */
export const blur = /* glsl */ `${HERE}
uniform sampler2D from, grain;
uniform vec2 along;
uniform float strength, push;
out vec4 color;
void main() {
  vec2 at = here();
  if (push > 0.) at += (textureLod(grain, at * .9 + .13, 5.).xy + textureLod(grain, at * 2.7 + .4, 4.).xy * .5 - .75) * push;
  vec4 sum = vec4(0.);
  float all = 0.;
  for (int i = -11; i <= 11; i++) {
    float weight = exp(-float(i * i) / (2. * strength * strength));
    sum += weight * texture(from, at + along * float(i));
    all += weight;
  }
  color = sum / all;
}`;

/** Icing draws together like a drop: round at its edge, a little lower in the middle. What lies under it shows through as a gentle swelling. */
export const pour = /* glsl */ `${HERE}${DEEP}
uniform sampler2D masks, grain;
uniform vec4 pick, tone;
uniform float strength, thick, edge;
layout(location = 0) out vec4 color;
layout(location = 1) out vec4 high;
void main() {
  float inside = deep(dot(texture(masks, here()), pick), strength) + .4;
  float on = clamp(inside * .8 + .5, 0., 1.);
  if (on <= 0.) discard;
  float rest = 1. - min(1., max(inside, 0.) / edge);
  float cloud = textureLod(grain, here() * 1.7, 5.).z - .8;
  float height = thick * sqrt(max(0., 1. - rest * rest)) * (.93 + .25 * cloud + .07 * exp(-pow((inside - edge * 1.25) / (edge * .7), 2.)));
  vec3 sugar = tone.rgb * (1. + .22 * cloud) * mix(vec3(.80, .73, .68), vec3(1.), smoothstep(.1, .62, height / thick));
  color = vec4(sugar, 1.) * on * tone.a;
  high = vec4(height * on, 0., 0., .70 * on);
}`;

export const front = /* glsl */ `${HERE}${TURNED}
uniform sampler2D dough, ice;
out vec4 color;
void main() {
  vec4 sugar = texture(ice, here());
  color = vec4(texture(dough, below(here())).rgb * (1. - sugar.a) + sugar.rgb, 1.);
}`;

/** Which way every point looks, and in the third channel how rough it is. */
export const frontRelief = /* glsl */ `${HERE}${TURNED}
uniform sampler2D dough, ice, high;
out vec4 color;
float at(vec2 where) { return texture(high, where).r; }
void main() {
  vec2 uv = here(), e = vec2(1.5 / size, 0.);
  float sugar = texture(ice, uv).a;
  vec4 crust = texture(dough, below(uv));
  float nw = at(uv - e.xx), ne = at(uv + vec2(e.x, -e.x)), sw = at(uv + vec2(-e.x, e.x)), se = at(uv + e.xx);
  vec2 rise = vec2(at(uv + e.xy) - at(uv - e.xy), at(uv + e.yx) - at(uv - e.yx)) * .5 + vec2(se + ne - sw - nw, se + sw - ne - nw) * .25;
  vec3 way = normalize(vec3(slopeOf(crust) * (1. - sugar * .93) - rise * .25 / (3. * 11.2 / size), 1.));
  color = vec4(way.xy * .5 + .5, mix(crust.z, .34 + .5 * (crust.z - .8), sugar), 1.);
}`;

/** How thick it is: above its middle, below it, and where there is icing. Heights are kept as (centimetres + 0.15) / 1.05. */
export const height = /* glsl */ `${HERE}${TURNED}${DEEP}
uniform sampler2D dough, ice, high, said;
uniform float strength;
out vec4 color;
void main() {
  vec2 uv = here(), under = below(uv);
  vec4 crust = texture(dough, under);
  float sugar = texture(ice, uv).a, letter = max(0., deep(texture(said, uv).r, strength));
  float top = mix(crust.x, textureLod(dough, under, 2.).x, sugar) + texture(high, uv).r * .25 / 1.05;
  color = vec4(top, crust.y - .07 * min(1., letter / 4.) / 1.05, sugar, 1.);
}`;

export const back = /* glsl */ `${HERE}${TURNED}${DEEP}
uniform sampler2D dough, said;
uniform float strength;
out vec4 color;
void main() {
  float letter = smoothstep(-.6, 2.6, deep(texture(said, here()).r, strength));
  color = vec4(mix(texture(dough, below(here())).rgb, vec3(.25, .125, .07), letter * .9), 1.);
}`;

export const backRelief = /* glsl */ `${HERE}${TURNED}${DEEP}
uniform sampler2D dough, said;
uniform float strength;
out vec4 color;
float pressed(vec2 at) {
  float rest = 1. - min(1., max(0., deep(texture(said, at).r, strength)) / 4.6);
  return .085 * sqrt(max(0., 1. - rest * rest));
}
void main() {
  vec2 uv = here(), e = vec2(1.3 / size, 0.);
  vec4 crust = texture(dough, below(uv));
  vec2 rise = vec2(pressed(uv + e.xy) - pressed(uv - e.xy), pressed(uv + e.yx) - pressed(uv - e.yx));
  vec3 way = normalize(vec3(slopeOf(crust) + rise / (2.6 * 11.2 / size), 1.));
  color = vec4(way.xy * .5 + .5, crust.z, 1.);
}`;
