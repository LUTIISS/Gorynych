/*
 * One picture of a gingerbread that is held over a table. It is a slab between two reliefs, and every ray walks through it until it meets something. The light
 * is the window of the room in which the table was photographed, so the thing belongs there. Centimetres.
 */

const GIVEN = /* glsl */ `
// The window over the page in points: its middle, half its size, its corners, and how much of it is there already
uniform vec4 panel;
uniform float corner, shown;
// Where the eye is. In "view": the tangents of half the width and height, and which part of the photograph is seen
uniform vec2 shift;
uniform vec3 eye, right, up, ahead;
uniform vec4 view;
// How the thing is turned, where it is, and where somebody has bitten: x, y, size, seed
uniform mat3 turn;
uniform vec3 at;
uniform vec4 bites[4];
uniform sampler2D height, front, frontRelief, back, backRelief, table, shade, room, crust;
uniform sampler3D look;
// The window of the room: where it is, how bright and how wide. Then what comes from everywhere else
uniform vec3 sun, glow, around[9];
uniform float wide, spin;
out vec4 result;

const float WIDE = 11.2, REACH = 5.5, TOP = .92, LOW = .46, PI = 3.14159265;
vec2 spot(vec2 p) { return p / WIDE + .5; }
vec2 thick(vec4 here) { return here.xy * 1.05 - .19; }`;

const SHAPE = /* glsl */ `
/** How far inside of a bite a point is. Teeth leave a row of small arcs. */
float bitten(vec2 p) {
  float deep = -9.;
  for (int i = 0; i < 4; i++) {
    if (bites[i].z <= 0.) continue;
    vec2 q = p - bites[i].xy;
    float teeth = 1. - .085 * abs(sin(atan(q.y, q.x) * 6. + bites[i].w));
    deep = max(deep, bites[i].z * teeth - length(q));
  }
  return deep;
}

float solid(vec3 p) {
  vec2 h = thick(textureLod(height, spot(p.xy), 0.));
  return max(max(p.z - h.x, -h.y - p.z), bitten(p.xy));
}

/** Where a ray is inside of the drum around it. */
bool passes(vec3 from, vec3 way, out float near, out float far) {
  float one = (TOP - from.z) / way.z, other = (-LOW - from.z) / way.z;
  near = min(one, other);
  far = max(one, other);
  float a = dot(way.xy, way.xy), b = dot(from.xy, way.xy), c = dot(from.xy, from.xy) - REACH * REACH;
  if (a > 1e-7) {
    float d = b * b - a * c;
    if (d < 0.) return false;
    near = max(near, (-b - sqrt(d)) / a);
    far = min(far, (-b + sqrt(d)) / a);
  } else if (c > 0.) return false;
  near = max(near, 0.);
  return far > near;
}

float meets(vec3 from, vec3 way, float near, float far) {
  float t = near, last = near;
  for (int i = 0; i < 120; i++) {
    float space = solid(from + way * t);
    if (space < .001) {
      float before = last, after = t;
      for (int k = 0; k < 7; k++) {
        float middle = .5 * (before + after);
        if (solid(from + way * middle) < .001) after = middle;
        else before = middle;
      }
      return after;
    }
    last = t;
    t += clamp(space * .45, .010, .28);
    if (t > far) break;
  }
  return -1.;
}

float eased(float open) { open = clamp(open, 0., 1.); return open * open * (3. - 2. * open); }

/** The window seen from a point of the thing: hidden, half hidden, or whole. */
float seen(vec3 p, vec3 way) {
  float t = .018, open = 1.;
  for (int i = 0; i < 34; i++) {
    vec3 q = p + way * t;
    if (q.z > TOP || q.z < -LOW || dot(q.xy, q.xy) > REACH * REACH) break;
    float space = solid(q);
    open = min(open, .5 + .5 * space / (t * wide + .004));
    if (open <= 0.) return 0.;
    t += clamp(abs(space) * .55, .014, .22);
  }
  return eased(open);
}

/** The thing as a plain disc, for what it does to the table. */
float disc(vec3 p) {
  vec3 q = transpose(turn) * (p - at);
  vec2 d = vec2(length(q.xy) - 5.14, abs(q.z - .14) - .36);
  float plain = min(max(d.x, d.y), 0.) + length(max(d, 0.)) - .13;
  return max(plain, min(bitten(q.xy), .6));
}`;

const LIGHT = /* glsl */ `
/** What comes from the whole room towards a surface. */
vec3 fromAround(vec3 n) {
  vec3 sum = around[0] * .282095 + .488603 * (around[1] * n.y + around[2] * n.z + around[3] * n.x);
  sum += 1.092548 * (around[4] * n.x * n.y + around[5] * n.y * n.z + around[7] * n.x * n.z);
  return max(vec3(0.), sum + around[6] * .315392 * (3. * n.z * n.z - 1.) + around[8] * .546274 * (n.x * n.x - n.y * n.y));
}

vec3 mirrored(vec3 way, float rough) {
  float c = cos(spin), s = sin(spin);
  way = vec3(c * way.x - s * way.y, s * way.x + c * way.y, way.z);
  vec2 where = vec2(.5 - atan(way.y, way.x) / (2. * PI), acos(clamp(way.z, -1., 1.)) / PI);
  vec3 found = textureLod(room, where, rough * 6.5).rgb;
  return found * found * 8.;
}

/** From light to the colours of the photograph. */
vec3 developed(vec3 color) {
  vec3 stops = clamp((log2(max(color, vec3(1e-6))) + 10.) / 16.5, 0., 1.);
  return texture(look, (stops * 32. + .5) / 33.).rgb;
}`;

const SKIN = /* glsl */ `
struct Skin { vec3 color, way; float rough, sugar, open; };

float grain(vec3 p) {
  float one = texture(frontRelief, p.xy * .37 + p.z * vec2(.21, .33)).z, other = texture(frontRelief, p.yz * .81 + p.x * vec2(.13, .29)).z;
  return .5 * (one + other);
}
vec3 undeveloped(vec3 color) { return pow(color, vec3(2.2)); }

/** The crumb: paler, full of holes, a little darker where the crust begins. */
Skin crumb(vec3 p, float below) {
  vec2 e = vec2(.03, 0.);
  vec3 way = -normalize(vec3(bitten(p.xy + e.xy) - bitten(p.xy - e.xy), bitten(p.xy + e.yx) - bitten(p.xy - e.yx), .0001));
  float a = grain(p * 1.7), b = grain(p * 4.1 + 3.);
  way = normalize(way + (vec3(a, b, grain(p * 3. + 7.)) - .78) * 2.6);
  float dark = max((1. - smoothstep(0., .10, below)) * .8, (1. - smoothstep(.70, .79, b)) * .55);
  vec3 color = mix(mix(vec3(.45, .235, .095), vec3(.62, .36, .16), smoothstep(.70, .86, a)), vec3(.24, .09, .032), dark);
  return Skin(color, way, .92, 0., mix(.55, 1., smoothstep(.70, .84, b)));
}

/** Its wall has no picture of its own: a strip of the front is laid around it, there and back again so that nobody finds the seam. */
void wall(inout Skin skin, vec3 p, float side) {
  vec2 uv = spot(p.xy), e = vec2(.008, 0.);
  vec2 l = textureLod(height, uv + e.xy, 2.).xy, r = textureLod(height, uv - e.xy, 2.).xy;
  vec2 t = textureLod(height, uv + e.yx, 2.).xy, u = textureLod(height, uv - e.yx, 2.).xy;
  vec2 outward = normalize(vec2(r.x + r.y - l.x - l.y, u.x + u.y - t.x - t.y) + 1e-5);
  float round = atan(p.y, p.x) * 5.4 / WIDE;
  vec2 along = .5 + vec2(.3 * (abs(fract(round / 1.2 + .5) * 4. - 2.) - 1.), p.z / WIDE + .11);
  vec3 relief = textureLod(frontRelief, along, .6).xyz;
  vec2 lean = relief.xy * 2. - 1.;
  vec3 way = normalize(vec3(outward, p.z * 1.7) + lean.x * vec3(-outward.y, outward.x, 0.) * .9 + vec3(0., 0., lean.y * .9));
  skin.way = normalize(mix(skin.way, way, side));
  skin.rough = mix(skin.rough, relief.z, side);
  skin.color = mix(skin.color, undeveloped(textureLod(crust, along, .6).rgb) * vec3(.74, .66, .58), side);
}

Skin skinAt(vec3 p) {
  vec2 uv = spot(p.xy);
  vec4 here = textureLod(height, uv, 0.);
  vec2 h = thick(here);
  float above = p.z - h.x, below = -h.y - p.z;
  if (bitten(p.xy) > max(above, below) - .004) return crumb(p, min(-above, -below));
  bool isFront = above > below;
  vec3 relief = isFront ? texture(frontRelief, uv).xyz : texture(backRelief, uv).xyz;
  vec2 lean = relief.xy * 2. - 1.;
  Skin skin;
  skin.way = vec3(lean, sqrt(max(.01, 1. - dot(lean, lean))) * (isFront ? 1. : -1.));
  skin.rough = relief.z;
  skin.color = undeveloped(isFront ? texture(front, uv).rgb : texture(back, uv).rgb);
  skin.sugar = isFront ? here.z : 0.;
  // Beside something that stands higher less of the room is seen.
  float broad = thick(textureLod(height, uv, 5.)).x;
  skin.open = isFront ? clamp(1. - 1.9 * max(0., broad - p.z), .35, 1.) : 1.;
  float side = 1. - smoothstep(isFront ? .12 : .03, isFront ? .46 : .20, isFront ? h.x : h.y);
  if (side > 0.) wall(skin, p, side);
  return skin;
}

vec3 thing(vec3 p, vec3 way) {
  Skin skin = skinAt(p);
  vec3 n = normalize(turn * skin.way), v = -way, own = transpose(turn) * sun;
  vec3 h = normalize(sun + v);
  float toSun = dot(n, sun), toEye = max(dot(n, v), .02);
  float open = toSun > -.25 ? seen(p + skin.way * .012, own) : 0.;
  // Sugar is lit a little way past its own edge, and what comes through is warmer
  float soft = mix(.03, .20, skin.sugar);
  vec3 through = vec3(clamp((toSun + soft) / (1. + soft), 0., 1.)) * vec3(1.05, .96, .88);
  vec3 lit = mix(vec3(clamp(toSun, 0., 1.)), through, skin.sugar * .7);
  // The table takes the light from below
  float overTable = at.z + (turn * p).z;
  float near = clamp(1. - .8 * smoothstep(0., 1., -n.z) * (1. - smoothstep(.3, 2.4, overTable)), .1, 1.);
  vec3 color = skin.color / PI * (glow * lit * open + fromAround(n) * skin.open * near);
  // Light on the skin: the window as wide as it is, and the room around it
  float a = max(.02, skin.rough * skin.rough) + wide * .5, toHalf = max(dot(n, h), 0.), day = max(toSun, 0.);
  float k = toHalf * toHalf * (a * a - 1.) + 1., spread = a * a / (PI * k * k);
  float edge = .04 + .96 * pow(1. - max(dot(v, h), 0.), 5.), hidden = .5 / mix(2. * day * toEye, day + toEye, a);
  float shine = mix(.55, 1., skin.sugar);
  color += glow * day * open * spread * hidden * edge * shine;
  // At its very edge sugar still shines like glass. Dough does not.
  float grazing = pow(1. - max(toEye, mix(.28, .05, skin.sugar)), 5.);
  float of = .04 * (1. - .7 * skin.rough) + (1. - skin.rough) * grazing * .5;
  return color + mirrored(reflect(way, n), skin.rough) * of * skin.open * near * shine;
}`;

const TABLE = /* glsl */ `
/** The photograph of the table was taken twice: in the light of the window, and without it. */
vec3 tableAt(vec2 where, vec3 way) {
  vec3 lit = texture(table, where).rgb;
  if (way.z >= 0.) return lit;
  vec3 p = eye - way * eye.z / way.z, to = at - p;
  float along = dot(to, sun), open = 1., t = .02;
  if (length(to - sun * along) < 5.8 + along * wide) {
    for (int i = 0; i < 34; i++) {
      float space = disc(p + sun * t);
      open = min(open, .5 + .5 * space / (t * wide + .01));
      if (open <= 0. || t > along + 6.) break;
      t += clamp(space * .7, .03, 2.2);
    }
  }
  open = eased(open);
  // Close to the table it also takes away what comes from the room
  float less = 0., weight = .5;
  if (at.z < 9.) {
    for (int i = 1; i <= 6; i++) {
      float high = .22 * float(i * i);
      less += weight * max(0., high - disc(p + vec3(0., 0., high))) / high;
      weight *= .72;
    }
  }
  return mix(texture(shade, where).rgb, lit, open) * mix(1., 1. - clamp(less, 0., 1.) * .62, 1. - .55 * open);
}

void main() {
  vec2 point = gl_FragCoord.xy + shift, s = (point - panel.xy) / panel.zw;
  vec3 way = normalize(ahead + right * s.x * view.x + up * s.y * view.y);
  vec3 from = transpose(turn) * (eye - at), inside = transpose(turn) * way;
  float near, far;
  if (passes(from, inside, near, far)) {
    float t = meets(from, inside, near, far);
    if (t > 0.) {
      result = vec4(developed(thing(from + inside * t, way)), 1.);
      return;
    }
  }
  // The window with its round corners, and nothing around it
  vec2 q = abs(point - panel.xy) - panel.zw + corner;
  float covers = clamp(.5 - (min(max(q.x, q.y), 0.) + length(max(q, 0.)) - corner), 0., 1.) * shown;
  if (covers <= 0.) {
    result = vec4(0.);
    return;
  }
  result = vec4(tableAt(vec2(s.x, -s.y) * view.zw * .5 + .5, way) * covers, covers);
}`;

export const picture = GIVEN + SHAPE + LIGHT + SKIN + TABLE;
