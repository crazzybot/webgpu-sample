import './style.css'
import { WebGpuCubeRenderer } from './webgpu/renderer'

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
  <main class="layout">
    <header class="header">
      <h1>WebGPU Spinning Cube</h1>
      <p>TypeScript + Vite demo using a local -> world -> view -> projection pipeline.</p>
    </header>
    <section class="viewport-wrap">
      <canvas id="gpu-canvas" aria-label="WebGPU cube render canvas"></canvas>
      <div id="status" class="status">Initializing GPU...</div>
    </section>
  </main>
`

const canvas = document.querySelector<HTMLCanvasElement>('#gpu-canvas')
const status = document.querySelector<HTMLDivElement>('#status')

if (!canvas || !status) {
  throw new Error('Failed to initialize app shell.')
}

if (!navigator.gpu) {
  status.textContent =
    'WebGPU is not available in this browser. Use a recent Chromium-based browser with WebGPU enabled.'
  status.classList.add('error')
} else {
  void bootstrap(canvas, status)
}

async function bootstrap(
  renderCanvas: HTMLCanvasElement,
  statusEl: HTMLDivElement,
): Promise<void> {
  try {
    const renderer = await WebGpuCubeRenderer.create(renderCanvas)
    statusEl.textContent = 'Rendering via WebGPU'

    const renderFrame = (timestampMs: number): void => {
      renderer.render(timestampMs * 0.001)
      requestAnimationFrame(renderFrame)
    }

    requestAnimationFrame(renderFrame)

    window.addEventListener('resize', () => renderer.resize())
  } catch (error) {
    statusEl.textContent =
      error instanceof Error ? error.message : 'Unexpected error during WebGPU initialization.'
    statusEl.classList.add('error')
  }
}
