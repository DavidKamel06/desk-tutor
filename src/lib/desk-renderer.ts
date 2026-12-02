/**
 * WebGL renderer for the DIY Desk View: draws a camera frame (or photo) onto a
 * canvas through a homography. The fragment shader maps every output pixel
 * back to its source position, so one draw call does flip + perspective warp.
 */
import { IDENTITY, toColumnMajor, type Mat3 } from "@/lib/homography";

const VERTEX = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  // a_pos is the output position in 0–1 with y pointing down (like the page).
  v_uv = a_pos;
  gl_Position = vec4(a_pos.x * 2.0 - 1.0, 1.0 - a_pos.y * 2.0, 0.0, 1.0);
}`;

const FRAGMENT = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform mat3 u_h;
uniform float u_clean; // 1.0 = Whitelines background removal
uniform vec2 u_px;     // one output pixel in 0–1 units

vec2 toSrc(vec2 uv) {
  vec3 p = u_h * vec3(uv, 1.0);
  return p.xy / p.z;
}
vec3 sampleAt(vec2 uv) {
  vec2 s = clamp(toSrc(uv), 0.0, 1.0);
  return texture2D(u_tex, s).rgb;
}

void main() {
  vec3 p = u_h * vec3(v_uv, 1.0);
  vec2 src = p.xy / p.z;
  if (p.z <= 0.0 || src.x < 0.0 || src.x > 1.0 || src.y < 0.0 || src.y > 1.0) {
    gl_FragColor = vec4(1.0); // outside the camera image: blank paper
    return;
  }
  vec3 c = texture2D(u_tex, src).rgb;
  if (u_clean < 0.5) {
    gl_FragColor = vec4(c, 1.0);
    return;
  }
  // Local paper brightness: the brightest of a ring of samples around the pixel
  // (ink strokes are thinner than the ring, so it lands on paper or a white line).
  // Dividing by it flattens uneven light and makes grey paper and white lines ~1.0.
  vec3 bg = c;
  for (int r = 1; r <= 2; r++) {
    float rad = float(r) * 9.0;
    for (int k = 0; k < 8; k++) {
      float a = float(k) * 0.785398 + float(r) * 0.39;
      bg = max(bg, sampleAt(v_uv + vec2(cos(a), sin(a)) * rad * u_px));
    }
  }
  vec3 ratio = clamp(c / max(bg, vec3(0.04)), 0.0, 1.0);
  float lum = dot(ratio, vec3(0.299, 0.587, 0.114));
  // Dividing per channel also removes the light's colour cast, so paper is
  // neutral here while every pen colour (even light yellow) is not.
  float chroma = max(ratio.r, max(ratio.g, ratio.b)) - min(ratio.r, min(ratio.g, ratio.b));
  // Paper = bright AND neutral. Grey paper next to a white line or the logo is
  // ~0.84 of the local white, so the ramp must end below that.
  float paper = smoothstep(0.6, 0.8, lum) * (1.0 - smoothstep(0.08, 0.2, chroma));
  // Ink: more contrast; coloured ink keeps its hue (a gentler curve for light pens).
  float colourful = smoothstep(0.08, 0.3, chroma);
  vec3 ink = pow(ratio, vec3(mix(2.2, 1.8, colourful)));
  gl_FragColor = vec4(mix(ink, vec3(1.0), paper), 1.0);
}`;

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const s = gl.createShader(type);
  if (!s) throw new Error("Couldn't create a WebGL shader");
  gl.shaderSource(s, source);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(`Shader didn't compile: ${log}`);
  }
  return s;
}

export type DeskRenderer = {
  canvas: HTMLCanvasElement;
  /** Draw `source` warped by `h` (output 0–1 -> source 0–1) into a width x height canvas. */
  render(source: TexImageSource, h: Mat3 | null, width: number, height: number, clean?: boolean): void;
  dispose(): void;
  /** True after the browser dropped the WebGL context; create a new renderer then. */
  lost(): boolean;
};

/** Returns null when WebGL is unavailable; the caller then shows an error. */
export function createDeskRenderer(canvas: HTMLCanvasElement): DeskRenderer | null {
  // preserveDrawingBuffer keeps the last frame readable for toDataURL (snapshot).
  const gl = canvas.getContext("webgl", {
    preserveDrawingBuffer: true,
    antialias: false,
    alpha: false,
  });
  if (!gl) return null;

  const vs = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  if (!program) throw new Error("Couldn't create a WebGL program");
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(`WebGL link failed: ${gl.getProgramInfoLog(program)}`);
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]),
    gl.STATIC_DRAW,
  );
  const aPos = gl.getAttribLocation(program, "a_pos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  // Camera frames are not power-of-two sized: no mipmaps, clamp at the edges.
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const uH = gl.getUniformLocation(program, "u_h");
  const uClean = gl.getUniformLocation(program, "u_clean");
  const uPx = gl.getUniformLocation(program, "u_px");

  let lost = false;
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
  };
  canvas.addEventListener("webglcontextlost", onLost);

  return {
    canvas,
    lost: () => lost || gl.isContextLost(),
    render(source, h, width, height, clean = false) {
      if (lost || gl.isContextLost()) return;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      gl.viewport(0, 0, width, height);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.uniformMatrix3fv(uH, false, toColumnMajor(h ?? IDENTITY));
      gl.uniform1f(uClean, clean ? 1 : 0);
      gl.uniform2f(uPx, 1 / width, 1 / height);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    },
    dispose() {
      canvas.removeEventListener("webglcontextlost", onLost);
      if (gl.isContextLost()) return;
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    },
  };
}
