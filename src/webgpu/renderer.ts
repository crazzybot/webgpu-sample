import {
  mat4LookAt,
  mat4Multiply,
  mat4Perspective,
  mat4RotationX,
  mat4RotationY,
  type Vec3,
} from '../math/mat4'
import {
  cubeIndexData,
  cubeVertexData,
  cubeVertexStride,
} from '../scene/cube'

const SHADER_CODE = /* wgsl */ `
struct Uniforms {
  modelViewProjection : mat4x4<f32>,
}

@group(0) @binding(0)
var<uniform> uniforms : Uniforms;

struct VSIn {
  @location(0) position : vec3<f32>,
  @location(1) color : vec3<f32>,
}

struct VSOut {
  @builtin(position) position : vec4<f32>,
  @location(0) color : vec3<f32>,
}

@vertex
fn vs_main(input : VSIn) -> VSOut {
  var output : VSOut;
  output.position = uniforms.modelViewProjection * vec4<f32>(input.position, 1.0);
  output.color = input.color;
  return output;
}

@fragment
fn fs_main(input : VSOut) -> @location(0) vec4<f32> {
  return vec4<f32>(input.color, 1.0);
}
`

export class WebGpuCubeRenderer {
  private readonly canvas: HTMLCanvasElement
  private readonly context: GPUCanvasContext
  private readonly device: GPUDevice
  private readonly presentationFormat: GPUTextureFormat
  private readonly pipeline: GPURenderPipeline

  private readonly vertexBuffer: GPUBuffer
  private readonly indexBuffer: GPUBuffer
  private readonly indexCount: number

  private readonly uniformBuffer: GPUBuffer
  private readonly bindGroup: GPUBindGroup

  private readonly cameraEye: Vec3 = [2.8, 2.4, 4.2]
  private readonly cameraTarget: Vec3 = [0, 0, 0]
  private readonly cameraUp: Vec3 = [0, 1, 0]

  private depthTexture: GPUTexture | null = null

  private constructor(
    canvas: HTMLCanvasElement,
    context: GPUCanvasContext,
    device: GPUDevice,
    format: GPUTextureFormat,
    pipeline: GPURenderPipeline,
    vertexBuffer: GPUBuffer,
    indexBuffer: GPUBuffer,
    indexCount: number,
    uniformBuffer: GPUBuffer,
    bindGroup: GPUBindGroup,
  ) {
    this.canvas = canvas
    this.context = context
    this.device = device
    this.presentationFormat = format
    this.pipeline = pipeline
    this.vertexBuffer = vertexBuffer
    this.indexBuffer = indexBuffer
    this.indexCount = indexCount
    this.uniformBuffer = uniformBuffer
    this.bindGroup = bindGroup

    this.resize()
  }

  static async create(canvas: HTMLCanvasElement): Promise<WebGpuCubeRenderer> {
    if (!navigator.gpu) {
      throw new Error('WebGPU is not supported in this browser.')
    }

    const adapter = await navigator.gpu.requestAdapter()
    if (!adapter) {
      throw new Error('No suitable GPU adapter was found.')
    }

    const device = await adapter.requestDevice()
    const context = canvas.getContext('webgpu')
    if (!context) {
      throw new Error('Unable to get a WebGPU context from canvas.')
    }

    const presentationFormat = navigator.gpu.getPreferredCanvasFormat()
    context.configure({
      device,
      format: presentationFormat,
      alphaMode: 'opaque',
    })

    const vertexBuffer = device.createBuffer({
      size: cubeVertexData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    })
    new Float32Array(vertexBuffer.getMappedRange()).set(cubeVertexData)
    vertexBuffer.unmap()

    const indexBuffer = device.createBuffer({
      size: cubeIndexData.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    })
    new Uint16Array(indexBuffer.getMappedRange()).set(cubeIndexData)
    indexBuffer.unmap()

    const uniformBuffer = device.createBuffer({
      size: 64,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })

    const shaderModule = device.createShaderModule({ code: SHADER_CODE })

    const bindGroupLayout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: 'uniform' },
        },
      ],
    })

    const pipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [bindGroupLayout],
    })

    const pipeline = device.createRenderPipeline({
      layout: pipelineLayout,
      vertex: {
        module: shaderModule,
        entryPoint: 'vs_main',
        buffers: [
          {
            arrayStride: cubeVertexStride,
            attributes: [
              {
                shaderLocation: 0,
                offset: 0,
                format: 'float32x3',
              },
              {
                shaderLocation: 1,
                offset: 3 * Float32Array.BYTES_PER_ELEMENT,
                format: 'float32x3',
              },
            ],
          },
        ],
      },
      fragment: {
        module: shaderModule,
        entryPoint: 'fs_main',
        targets: [{ format: presentationFormat }],
      },
      primitive: {
        topology: 'triangle-list',
        cullMode: 'back',
      },
      depthStencil: {
        format: 'depth24plus',
        depthWriteEnabled: true,
        depthCompare: 'less',
      },
    })

    const bindGroup = device.createBindGroup({
      layout: bindGroupLayout,
      entries: [
        {
          binding: 0,
          resource: { buffer: uniformBuffer },
        },
      ],
    })

    return new WebGpuCubeRenderer(
      canvas,
      context,
      device,
      presentationFormat,
      pipeline,
      vertexBuffer,
      indexBuffer,
      cubeIndexData.length,
      uniformBuffer,
      bindGroup,
    )
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1
    const width = Math.max(1, Math.floor(this.canvas.clientWidth * dpr))
    const height = Math.max(1, Math.floor(this.canvas.clientHeight * dpr))

    if (this.canvas.width === width && this.canvas.height === height) {
      return
    }

    this.canvas.width = width
    this.canvas.height = height

    if (this.depthTexture) {
      this.depthTexture.destroy()
    }

    this.depthTexture = this.device.createTexture({
      size: [width, height],
      format: 'depth24plus',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    })

    this.context.configure({
      device: this.device,
      format: this.presentationFormat,
      alphaMode: 'opaque',
    })
  }

  render(timeSeconds: number): void {
    this.resize()

    const aspect = this.canvas.width / this.canvas.height

    const model = mat4Multiply(
      mat4RotationY(timeSeconds),
      mat4RotationX(timeSeconds * 0.7),
    )
    const view = mat4LookAt(this.cameraEye, this.cameraTarget, this.cameraUp)
    const projection = mat4Perspective((60 * Math.PI) / 180, aspect, 0.1, 100)

    // Local -> World -> View -> Projection
    const modelView = mat4Multiply(view, model)
    const modelViewProjection = mat4Multiply(projection, modelView)

    this.device.queue.writeBuffer(
      this.uniformBuffer,
      0,
      modelViewProjection.buffer,
      modelViewProjection.byteOffset,
      modelViewProjection.byteLength,
    )

    const commandEncoder = this.device.createCommandEncoder()

    const colorAttachment: GPURenderPassColorAttachment = {
      view: this.context.getCurrentTexture().createView(),
      clearValue: { r: 0.05, g: 0.06, b: 0.09, a: 1 },
      loadOp: 'clear',
      storeOp: 'store',
    }

    const depthAttachment: GPURenderPassDepthStencilAttachment = {
      view: this.depthTexture!.createView(),
      depthClearValue: 1,
      depthLoadOp: 'clear',
      depthStoreOp: 'store',
    }

    const pass = commandEncoder.beginRenderPass({
      colorAttachments: [colorAttachment],
      depthStencilAttachment: depthAttachment,
    })

    pass.setPipeline(this.pipeline)
    pass.setBindGroup(0, this.bindGroup)
    pass.setVertexBuffer(0, this.vertexBuffer)
    pass.setIndexBuffer(this.indexBuffer, 'uint16')
    pass.drawIndexed(this.indexCount)
    pass.end()

    this.device.queue.submit([commandEncoder.finish()])
  }
}
