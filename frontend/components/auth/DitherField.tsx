"use client";

import { useEffect, useRef } from "react";

/**
 * A slow, dithered noise field: domain-warped fbm, quantised through a 4x4
 * ordered Bayer matrix so it reads as printed rather than glossy. Raw WebGL,
 * no dependency.
 *
 * Cheap by construction: the canvas renders at one pixel per PIXEL css px
 * (then scales up with image-rendering: pixelated, which is also what makes
 * the dither visible), runs at most 30 fps, and stops when the tab is hidden
 * or the panel is off screen. Reduced motion draws one still frame. Without
 * WebGL the CSS background under the canvas shows instead.
 */
const PIXEL = 3;
const FRAME_MS = 1000 / 30;

const VERTEX = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`;

const FRAGMENT = `
precision mediump float;
uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_pointer;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
  return v;
}

// Recursive ordered dither: bayer2 builds the 4x4 matrix in two steps.
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.y;
  vec2 p = uv * 1.8;
  float t = u_time * 0.035;

  // The pointer nudges the warp a little; it never drives the motion.
  vec2 nudge = (u_pointer - 0.5) * 0.35;

  vec2 q = vec2(fbm(p + vec2(0.0, t)), fbm(p + vec2(5.2, 1.3) - t));
  vec2 r = vec2(fbm(p + 4.0 * q + vec2(1.7, 9.2) + nudge + 0.6 * t),
                fbm(p + 4.0 * q + vec2(8.3, 2.8) - 0.4 * t));
  float f = fbm(p + 4.0 * r);
  f = smoothstep(0.3, 0.9, f);

  // Fade toward the bottom, where the build log sits.
  f *= mix(0.45, 1.0, smoothstep(0.0, 0.7, gl_FragCoord.y / u_res.y));

  float level = floor(f * 4.0 + bayer4(gl_FragCoord.xy)) / 4.0;

  vec3 bg = vec3(0.039, 0.039, 0.043);     // --bg
  vec3 mid = vec3(0.105, 0.108, 0.118);    // between --surface-raised and --border
  vec3 blue = vec3(0.13, 0.34, 0.60);      // --accent, dimmed
  vec3 col = mix(bg, mid, smoothstep(0.0, 0.5, level));
  col = mix(col, blue, smoothstep(0.5, 1.0, level) * 0.6);
  gl_FragColor = vec4(col, 1.0);
}
`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function DitherField({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
    if (!gl) return;

    const vs = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vs || !fs || !program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(program, "u_res");
    const uTime = gl.getUniformLocation(program, "u_time");
    const uPointer = gl.getUniformLocation(program, "u_pointer");

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    // Pointer eases toward its target so the field drifts instead of snapping.
    const pointer = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
    // Start somewhere in the middle of the loop, so the first frame isn't always the same.
    const t0 = performance.now() - Math.random() * 60_000;
    let raf = 0;
    let last = 0;
    let visible = true;

    function resize() {
      const w = Math.max(1, Math.round(canvas!.clientWidth / PIXEL));
      const h = Math.max(1, Math.round(canvas!.clientHeight / PIXEL));
      if (canvas!.width !== w || canvas!.height !== h) {
        canvas!.width = w;
        canvas!.height = h;
        gl!.viewport(0, 0, w, h);
      }
      gl!.uniform2f(uRes, w, h);
    }

    function draw(now: number) {
      pointer.x += (pointer.tx - pointer.x) * 0.04;
      pointer.y += (pointer.ty - pointer.y) * 0.04;
      gl!.uniform1f(uTime, (now - t0) / 1000);
      gl!.uniform2f(uPointer, pointer.x, pointer.y);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    }

    function loop(now: number) {
      raf = requestAnimationFrame(loop);
      if (now - last < FRAME_MS) return;
      last = now;
      draw(now);
    }

    function start() {
      cancelAnimationFrame(raf);
      resize();
      if (reduceMotion.matches || !visible || document.hidden) {
        draw(performance.now());
        return;
      }
      raf = requestAnimationFrame(loop);
    }

    function onPointerMove(event: PointerEvent) {
      if (event.pointerType !== "mouse") return;
      const rect = canvas!.getBoundingClientRect();
      pointer.tx = (event.clientX - rect.left) / rect.width;
      pointer.ty = 1 - (event.clientY - rect.top) / rect.height;
    }

    const resizeObserver = new ResizeObserver(() => {
      resize();
      if (reduceMotion.matches) draw(performance.now());
    });
    resizeObserver.observe(canvas);

    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      start();
    });
    intersection.observe(canvas);

    document.addEventListener("visibilitychange", start);
    reduceMotion.addEventListener("change", start);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    start();

    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      intersection.disconnect();
      document.removeEventListener("visibilitychange", start);
      reduceMotion.removeEventListener("change", start);
      window.removeEventListener("pointermove", onPointerMove);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden className={className} style={{ imageRendering: "pixelated" }} />;
}
