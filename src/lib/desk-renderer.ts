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
void main() {
  vec3 p = u_h * vec3(v_uv, 1.0);
  vec2 src = p.xy / p.z;
  if (p.z <= 0.0 || src.x < 0.0 || src.x > 1.0 || src.y < 0.0 || src.y > 1.0) {
    gl_FragColor = vec4(1.0); // outside the camera image: blank paper
  } else {
    gl_FragColor = texture2D(u_tex, src);
  }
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
  render(source: TexImageSource, h: Mat3 | null, width: number, height: number): void;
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

  let lost = false;
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
  };
  canvas.addEventListener("webglcontextlost", onLost);

  return {
    canvas,
    lost: () => lost || gl.isContextLost(),
    render(source, h, width, height) {
      if (lost || gl.isContextLost()) return;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      gl.viewport(0, 0, width, height);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.uniformMatrix3fv(uH, false, toColumnMajor(h ?? IDENTITY));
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
