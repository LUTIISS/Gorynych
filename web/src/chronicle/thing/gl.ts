import { STEPS } from "./icing";

/** One triangle over everything: what is seen is made in the fragment shader. */
const EVERYWHERE = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2. - 1., 0., 1.);
}`;

export interface Program {
  use(): void;
  at(name: string): WebGLUniformLocation | null;
}

export function programOf(gl: WebGL2RenderingContext, fragment: string): Program {
  const program = gl.createProgram();
  const parts = [
    [gl.VERTEX_SHADER, EVERYWHERE],
    [gl.FRAGMENT_SHADER, `#version 300 es\nprecision highp float;\nprecision highp sampler3D;\n${fragment}`],
  ] as const;
  for (const [kind, source] of parts) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? "a shader");
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "a program");
  const places = new Map<string, WebGLUniformLocation | null>();
  return {
    use: () => gl.useProgram(program),
    at(name) {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
      return places.get(name)!;
    },
  };
}

type Edge = "ends" | "repeats";

function around(gl: WebGL2RenderingContext, edge: Edge, across: Edge = edge) {
  const wrap = { ends: gl.CLAMP_TO_EDGE, repeats: gl.REPEAT };
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap[across]);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap[edge]);
}

/** Empty, to be painted on. With several levels it can also be read from afar. */
export function sheet(gl: WebGL2RenderingContext, size: number, levels = 1, format: number = gl.RGBA8, edge: Edge = "ends"): WebGLTexture {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, levels, format, size, size);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  around(gl, edge);
  return texture;
}

/** `isUpright`: its first row lies at the top, as in a file, and not at the bottom, as everything that is computed here. */
export function photo(gl: WebGL2RenderingContext, picture: TexImageSource, { isUpright = false, edge = "ends", across = edge }: { isUpright?: boolean; edge?: Edge; across?: Edge } = {}): WebGLTexture {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, !isUpright);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  around(gl, edge, across);
  return texture;
}

/** The film: every step of light, and the colour it gets. In the file its steps of blue lie side by side as squares, here one lies over the other. */
export function readFilm(picture: CanvasImageSource): Uint8Array {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [STEPS * STEPS, STEPS];
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  pen.drawImage(picture, 0, 0);
  const flat = new Uint32Array(pen.getImageData(0, 0, canvas.width, STEPS).data.buffer);
  const cube = new Uint32Array(STEPS ** 3);
  for (let blue = 0; blue < STEPS; blue++) {
    for (let green = 0; green < STEPS; green++) {
      const row = (green * STEPS + blue) * STEPS;
      cube.set(flat.subarray(row, row + STEPS), (blue * STEPS + green) * STEPS);
    }
  }
  return new Uint8Array(cube.buffer);
}

export function filmOf(gl: WebGL2RenderingContext, film: Uint8Array): WebGLTexture {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_3D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, STEPS, STEPS, STEPS, 0, gl.RGBA, gl.UNSIGNED_BYTE, film);
  for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, filter, gl.LINEAR);
  for (const way of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, way, gl.CLAMP_TO_EDGE);
  return texture;
}
