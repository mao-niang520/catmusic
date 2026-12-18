import { useEffect, useRef } from 'react'
import type { Rgb } from '../lib/palette'
import { audioEnergy } from '../state/player'

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`

const FRAG = `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform vec2 uRes;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
uniform float uLevel;
uniform float uBass;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.02 + vec2(17.0, 9.0);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = vUv;
  vec2 p = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float t = uTime * 0.028;

  vec2 q = vec2(fbm(p * 1.35 + t), fbm(p * 1.35 - t + 4.7));
  vec2 r = vec2(
    fbm(p * 1.9 + q * 1.9 + vec2(t * 1.6, -t * 0.8)),
    fbm(p * 1.9 + q * 1.9 + vec2(-t * 1.1, t * 1.4) + 3.1)
  );
  float n = fbm(p * 1.5 + r * 2.4 + t * 0.6);

  float flow = 0.5 + 0.5 * sin((p.x * 1.7 + p.y * 1.1 + n * 2.6) * 2.4 + t * 4.0);
  float bloom = smoothstep(0.18, 0.95, n * 0.75 + flow * 0.4 + uLevel * 0.12);

  vec3 col = mix(vec3(0.022, 0.026, 0.038), uC0, smoothstep(0.2, 0.9, n + flow * 0.2));
  col = mix(col, uC1, smoothstep(0.55, 1.0, bloom) * 0.85);
  col = mix(col, uC2, smoothstep(0.72, 1.0, flow * 0.55 + n * 0.5) * 0.55);

  float beam = pow(max(0.0, 1.0 - abs(p.x + sin(t * 2.0 + p.y * 1.6) * 0.42)), 3.2);
  col += uC2 * beam * (0.12 + uLevel * 0.25);

  float glow = exp(-length(p * vec2(0.75, 1.15)) * 2.2);
  col += uC1 * glow * (0.1 + uBass * 0.14);

  float vig = smoothstep(1.5, 0.3, length(p * vec2(0.95, 1.25)));
  col = mix(vec3(0.016, 0.018, 0.026), col, vig * 0.94);

  float grain = hash(uv * uRes + fract(uTime) * 100.0) - 0.5;
  col += grain * 0.014;

  gl_FragColor = vec4(col, 1.0);
}
`

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn(gl.getShaderInfoLog(shader))
    gl.deleteShader(shader)
    return null
  }
  return shader
}

export function Aurora({
  colors,
  enabled,
  still
}: {
  colors: Rgb[]
  enabled: boolean
  still: boolean
}): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const colorsRef = useRef(colors)
  colorsRef.current = colors

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !enabled) return
    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: 'high-performance'
    })
    if (!gl) {
      canvas.classList.add('aurora-failed')
      return
    }

    const vs = compile(gl, gl.VERTEX_SHADER, VERT)
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG)
    const program = gl.createProgram()
    if (!vs || !fs || !program) return
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn(gl.getProgramInfoLog(program))
      return
    }
    gl.useProgram(program)

    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const aPos = gl.getAttribLocation(program, 'aPos')
    gl.enableVertexAttribArray(aPos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

    const uniform = (name: string): WebGLUniformLocation | null => gl.getUniformLocation(program, name)
    const uTime = uniform('uTime')
    const uRes = uniform('uRes')
    const uC0 = uniform('uC0')
    const uC1 = uniform('uC1')
    const uC2 = uniform('uC2')
    const uLevel = uniform('uLevel')
    const uBass = uniform('uBass')

    let raf = 0
    let start = performance.now()
    let width = 0
    let height = 0
    const scale = 0.62

    const resize = (): void => {
      const rect = canvas.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 1.6)
      width = Math.max(2, Math.floor(rect.width * dpr * scale))
      height = Math.max(2, Math.floor(rect.height * dpr * scale))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
        gl.viewport(0, 0, width, height)
      }
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)

    if (still) {
      raf = requestAnimationFrame(() => {
        resize()
        gl.uniform1f(uTime, 24)
        gl.uniform2f(uRes, width, height)
        const [c0, c1, c2] = colorsRef.current
        gl.uniform3f(uC0, c0.r / 255, c0.g / 255, c0.b / 255)
        gl.uniform3f(uC1, c1.r / 255, c1.g / 255, c1.b / 255)
        gl.uniform3f(uC2, c2.r / 255, c2.g / 255, c2.b / 255)
        gl.uniform1f(uLevel, 0.3)
        gl.uniform1f(uBass, 0.2)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      })
      return () => {
        cancelAnimationFrame(raf)
        observer.disconnect()
        gl.deleteProgram(program)
        gl.deleteShader(vs)
        gl.deleteShader(fs)
        gl.deleteBuffer(buffer)
        gl.bindBuffer(gl.ARRAY_BUFFER, null)
        gl.useProgram(null)
        // Ask ANGLE to release the context's GPU surfaces now instead of
        // waiting for the (possibly deferred) renderer garbage collection.
        gl.getExtension('WEBGL_lose_context')?.loseContext()
        canvas.width = 1
        canvas.height = 1
      }
    }

    let last = -1
    const render = (now: number): void => {
      raf = requestAnimationFrame(render)
      const t = (now - start) / 1000
      if (now - last < 1000 / 45) return
      last = now
      resize()
      const energy = audioEnergy()
      gl.uniform1f(uTime, t)
      gl.uniform2f(uRes, width, height)
      const [c0, c1, c2] = colorsRef.current
      gl.uniform3f(uC0, c0.r / 255, c0.g / 255, c0.b / 255)
      gl.uniform3f(uC1, c1.r / 255, c1.g / 255, c1.b / 255)
      gl.uniform3f(uC2, c2.r / 255, c2.g / 255, c2.b / 255)
      gl.uniform1f(uLevel, energy.level)
      gl.uniform1f(uBass, energy.bass)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    raf = requestAnimationFrame(render)

    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
      gl.deleteProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
      gl.deleteBuffer(buffer)
      gl.bindBuffer(gl.ARRAY_BUFFER, null)
      gl.useProgram(null)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      canvas.width = 1
      canvas.height = 1
    }
  }, [enabled, still])

  return <canvas ref={canvasRef} className="aurora-canvas" aria-hidden="true" />
}
